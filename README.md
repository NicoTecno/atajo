# Atajo

Acortador de enlaces con estadísticas. Cada enlace redirige y cuenta los clics por país, dispositivo, navegador, sistema y origen.

- Enlaces con **caducidad** (1 hora, 1, 7 o 30 días, o una fecha concreta).
- Enlaces con **contraseña**.
- **Límite de peticiones por IP**, más estricto al crear enlaces y al probar contraseñas.
- Alias personalizados, borrado, y bots contados aparte.

## Arrancar

Requiere Node 24 o superior.

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npm start
```

Abre <http://localhost:3000>. Para ver el panel con datos inventados:

```powershell
npm run seed
```

Para desarrollar con recarga en caliente, `npm run dev` (interfaz en <http://localhost:5173>).
Tras un `npm run build` hay que reiniciar `npm start`.

| Orden | Qué hace |
| --- | --- |
| `npm test` | Tests de la API |
| `npm run typecheck` | Comprobación de tipos |

## Configuración

Copia `.env.example` a `.env`. Cada variable está explicada en el propio archivo.

## Cómo está hecho

```
src/server   Fastify + SQLite (node:sqlite). El servidor ejecuta TypeScript sin compilar.
src/web      React + Vite
src/shared   Tipos compartidos entre ambos
test         Tests con node:test
```

### API

| Método y ruta | Descripción |
| --- | --- |
| `POST /api/links` | Crea un enlace: `{ url, alias?, password?, expiresAt? }`. Devuelve `manageKey` una sola vez |
| `GET /api/links/:slug/stats?days=7\|30\|90&tz=` | Estadísticas (`Authorization: Bearer <manageKey>`) |
| `DELETE /api/links/:slug` | Borra enlace y clics (misma cabecera) |
| `POST /api/links/summary` | Resumen de varios enlaces propios |
| `GET /:slug` | Redirige, o pide la contraseña |

### Decisiones

- **Sin cuentas.** Cada enlace tiene una clave de gestión. El navegador la guarda, y el enlace privado del panel (`/panel/slug#k=…`) permite abrirlo en otro sitio. Lo que va tras `#` no llega al servidor. Si se pierde la clave, no hay forma de recuperarla.
- **Privacidad.** No se guardan IP ni user-agent; del origen solo el dominio.
- **Seguridad.** Contraseñas con scrypt; de la clave de gestión solo se guarda el hash. Solo se admiten destinos `http` y `https`.
- **Redirección 302 sin caché**, para que cada visita se cuente.
- **País.** Base local [geo-whois-asn-country](https://github.com/sapics/ip-location-db), o la cabecera de tu CDN con `COUNTRY_HEADER`. En local todo aparece como «Sin identificar» porque la IP es `127.0.0.1`.

## Antes de publicarlo en internet

- Sirve por HTTPS y pon `BASE_URL` con el dominio real.
- Detrás de un proxy, ajusta `TRUST_PROXY`. Si no, todos los visitantes comparten la IP del proxy: el límite los frena juntos y el país sale mal.
- Cualquiera puede crear enlaces. No hay lista de dominios maliciosos ni forma de denunciar; un acortador abierto se usa para phishing. Añade una de las dos cosas o restringe quién crea.
- El límite de peticiones vive en memoria: vale para una sola instancia.
- La base de países se actualiza al actualizar su paquete npm.
