# ApiGateway

[![CI](https://github.com/Smejia11/ApiGateway/actions/workflows/ci.yml/badge.svg)](https://github.com/Smejia11/ApiGateway/actions/workflows/ci.yml)

Puerta de entrada HTTP escrita en **Express + TypeScript**. Recibe las peticiones de clientes externos, las autentica con JWT y las reenvía al microservicio correspondiente. Los servicios internos no quedan expuestos.

```
cliente ──► /external/generateJsonCore ──► [CORS · rate limit · JWT] ──► UPSTREAM_CORE_URL/api/v1/core/generateJsonCore
```

## Qué hace

| Capa | Implementación |
| --- | --- |
| Autenticación | Passport con dos estrategias JWT: tokens internos (`JWT_SECRET`) y de consumidores externos (`JWT_SECRET_SERVICES`). El algoritmo está fijado por configuración, así que el token no decide cómo se verifica. |
| Autorización | `checkRoles([...])` lee el rol del token ya verificado (`req.user`) y responde 403 si no alcanza. |
| Proxy | `http-proxy-middleware` reenvía el cuerpo sin parsearlo (*streaming*), conserva sub-rutas y *query string*, y propaga `X-Request-Id`. |
| Fallos del upstream | 502 inmediato si el servicio está caído; 504 si supera `PROXY_TIMEOUT_MS`. La petición nunca queda colgada. |
| Cuerpo de la petición | Se revisa sin leerlo, así sigue en *streaming*: sin `Content-Length` (chunked) → 411; más de `BODY_LIMIT_BYTES` → 413 y se cierra la conexión; `Content-Type` fuera de `BODY_CONTENT_TYPES` → 415. El upstream no recibe nada en esos casos. La validación del contenido queda en cada servicio. |
| Rate limiting | `express-rate-limit` por cliente (50 peticiones / 15 min por defecto), con cabeceras `RateLimit-*` estándar. |
| Cabeceras de seguridad | Helmet (CSP, `X-Frame-Options: DENY`, HSTS…), `Permissions-Policy` y sin `X-Powered-By`. |
| CORS | Lista blanca configurable; un origen no permitido recibe 403. |
| Logs | Pino en JSON a stdout con id de petición; `Authorization` y `Cookie` se ocultan (`[Redacted]`). |
| Id de petición | Un `X-Request-Id` del cliente solo se acepta si cumple `[A-Za-z0-9._:-]`, de 1 a 128 caracteres; si no, se genera un UUID. El valor se devuelve en la respuesta, se reenvía al upstream y se escribe en los logs, así que el cliente no puede meter espacios, comillas ni markup (CWE-117). La validación usa [`express-validator-regex-timeout-sm`](https://github.com/Smejia11/express-validator-regex-timeout-sm): tipo, longitud antes de la regex, coincidencia completa y límite de tiempo, con fallo cerrado. Cuesta unos 0,1 ms por petición que trae el header. |
| Errores | Formato JSON único (`message`, `statusCode`, `idRequest`, `timestamp` ISO). La traza solo aparece en `dev`/`uat`. |
| Operación | `GET /health` para *probes*; apagado ordenado con SIGTERM (termina las peticiones en curso). |

## Requisitos

- Node.js 20.19 o superior (CI prueba 20 y 22).

## Uso

```bash
npm ci
cp .env.example .env        # ajusta secretos y URL del upstream
npm run dev                 # recarga con nodemon, logs legibles
```

Producción:

```bash
npm run build               # compila a DeployPackage/
NODE_ENV=prod JWT_SECRET=... JWT_SECRET_SERVICES=... npm start
```

Si falta un secreto, el proceso no arranca y dice cuál falta.

## Configuración

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `NODE_ENV` | `prod` | `dev` y `uat` incluyen la traza en los errores. |
| `PORT` | `9091` | Puerto HTTP. |
| `TRUST_PROXY` | `1` | Proxies delante del gateway (para obtener la IP real del cliente). |
| `CORS_ORIGINS` | `http://localhost:3004` | Orígenes permitidos, separados por coma. |
| `UPSTREAM_CORE_URL` | `http://localhost:9087` | URL base del servicio core. |
| `PROXY_TIMEOUT_MS` | `30000` | Tiempo máximo de espera al upstream. |
| `BODY_LIMIT_BYTES` | `1048576` | Tamaño máximo del cuerpo (1 MiB). |
| `BODY_CONTENT_TYPES` | `application/json` | Tipos de contenido aceptados para un cuerpo, separados por coma. |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX` | `900000` / `50` | Ventana y límite por cliente. |
| `JWT_SECRET` / `JWT_ALGORITHM` | — / `HS256` | Tokens internos. **Obligatorio.** |
| `JWT_SECRET_SERVICES` / `JWT_ALGORITHM_SERVICES` | — / `HS256` | Tokens de consumidores externos. **Obligatorio.** |
| `LOG_LEVEL` | `info` (`debug` en dev) | Nivel de Pino. |

## Pruebas

```bash
npm test          # 32 pruebas con node:test + Supertest
npm run lint
npm run typecheck
```

Las pruebas de integración levantan un upstream HTTP real y firman tokens reales. Cubren:

- token ausente, firmado con otro secreto, expirado o con otro algoritmo (401)
- reenvío de ruta, sub-ruta, *query string*, cuerpo JSON y `X-Request-Id`
- `X-Request-Id` mal formado (espacios, comillas, markup, no ASCII, más de 128 caracteres): se reemplaza por un UUID
- cuerpo sin `Content-Length` (411), demasiado grande (413) o que no es JSON (415), sin llegar al upstream
- upstream caído (502) y lento (504)
- cabeceras de seguridad, CORS (403) y rate limiting (429)

GitHub Actions ejecuta lint, typecheck, pruebas y build en cada push y pull request.

## Estructura

```
src/
  app.ts                    # createApp(config): arma middlewares y rutas sin escuchar
  server.ts                 # arranque, SIGTERM y errores no controlados
  config/                   # loadConfig(): lee y valida variables de entorno
  auth/                     # Passport, estrategias JWT y definición de rutas publicadas
  middlewares/              # auth, proxy, errores, helmet, logs, rate limit
test/                       # node:test + Supertest
```

Para publicar otra ruta, agrega un `Service` en `src/auth/services/externalApi/index.ts`.

## Licencia

MIT
