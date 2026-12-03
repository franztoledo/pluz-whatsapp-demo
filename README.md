# Simulador de WhatsApp · Pluz Energía (demo)

Herramienta para mostrar el flujo del asistente en el pitch del hackatón.
**No es WhatsApp real**: es una web estática que habla con la API del asistente.
Sin frameworks, sin build y sin CDNs.

## Cómo correrlo

```powershell
cd C:\HACKATON\pluz-whatsapp-demo
python -m http.server 5173 --bind 0.0.0.0
```

- **En la laptop**: <http://localhost:5173> → marco de celular centrado.
- **En un celular** (misma red Wi-Fi): `http://IP-DE-LA-LAPTOP:5173` → el chat ocupa toda la pantalla.
  La IP se ve con `ipconfig` (adaptador Wi-Fi/Ethernet, no los virtuales).

La URL del asistente se elige en este orden: `?api=` en la URL de la página, luego `api` en [config.js](config.js)
y, si ambos están vacíos, `http://{el mismo host}:8000`.

### Para que funcione desde el celular, el asistente debe:

1. Escuchar en todas las interfaces: `uvicorn ... --host 0.0.0.0 --port 8000`.
2. Permitir CORS para el origen del celular, por ejemplo `http://192.168.18.31:5173`
   (o un `allow_origin_regex` como `http://(localhost|192\.168\.\d+\.\d+):5173`).
3. Windows puede pedir permiso de firewall para Python en los puertos 5173 y 8000 (red privada).

## Foto de ejemplo para la galería

📎 → **Foto** abre una galería con tres versiones de `muestras/fachada.jpg`:
**Fachada (buena)**, **(de noche)** y **(movida)**. Las dos últimas se generan en el navegador.
Todas se envían como JPEG de máximo 1024 px por lado. Abajo está "Subir desde mi dispositivo".

**Pon una foto propia en `muestras/fachada.jpg`**: de día, sin personas y sin el número de casa visible.
Si falta, la galería solo muestra "Subir desde mi dispositivo" y deja un aviso en la consola.

## Menú del presentador

En el chat, el ícono **⋮** de la cabecera abre:

- **Recordatorio de víspera** → `POST /api/v1/assistant/rounds/day-before?phone=…`
- **Saltar al día de la visita** → `POST /api/v1/assistant/demo/visit-today?phone=…` (si el asistente responde 404, sale un aviso discreto)
- **Día de la visita** → `POST /api/v1/assistant/rounds/visit-day?phone=…`
- **Reiniciar demo** → `POST /api/v1/assistant/reset` (pide confirmación y vuelve a la solicitud)

## Cómo funciona

- **Simular solicitud** (nombre, celular de 9 dígitos que empieza en 9, distrito) hace
  `POST /api/v1/assistant/requests` y abre el chat.
- El chat se dibuja siempre desde `GET /api/v1/whatsapp/conversations/{phone}`, al enviar y cada 1,5 s.
- Los botones del último mensaje con botones están activos hasta que el cliente responde.
- Un mensaje con `tipo: "ON_THE_WAY"` o con "viene en camino" en el texto se ve como una tarjeta
  con mapa y código de visita.
- Si el asistente no responde, aparece un aviso discreto dentro del chat.
- El último nombre, celular y distrito se recuerdan en `localStorage`.

## Publicar en Render

El simulador es un sitio estático: no necesita build y todas sus rutas son relativas.

1. **Configura `config.js`** con la URL pública (HTTPS) del asistente:
   ```js
   window.PLUZ_CONFIG = { api: "https://tu-asistente.onrender.com", demoKey: "" };
   ```
   En Render, la opción por defecto (`http://{host}:8000`) no sirve: hay que poner `api`.
   Para cambiarla sin volver a publicar, se puede abrir la página con `?api=https://…`.
2. **Sube esta carpeta a un repositorio de GitHub o GitLab**, incluida `muestras/fachada.jpg`.
3. En Render: **New → Static Site**, elige el repositorio y usa:
   - **Build Command**: vacío (o `echo listo`)
   - **Publish Directory**: `.` (o la subcarpeta donde esté `index.html`)
4. **En el asistente**:
   - Permite CORS para el dominio del sitio, por ejemplo `https://pluz-simulador.onrender.com`.
   - Si usas `demoKey`, permite también el header `X-Demo-Key` (`allow_headers`).
   - Debe servirse por HTTPS: una página HTTPS no puede llamar a una API `http://`.

`demoKey` viaja en `config.js`, que es público. Solo evita que un visitante cualquiera dispare
las rondas o el reinicio. No es una protección real.

## Pruebas de la lógica (sin backend)

```powershell
node --test tests/logica.test.js
```
