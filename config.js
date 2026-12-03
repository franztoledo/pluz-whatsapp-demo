// Configuración del simulador. Se carga antes de app.js.
//   api:     URL del asistente, p. ej. "https://pluz-asistente.onrender.com" (vacío = http://{host}:8000).
//            ?api= en la URL de la página tiene prioridad sobre este valor.
//   demoKey: si no está vacío, el menú ⋮ (rondas, demo, reset) lo envía en el header X-Demo-Key.
//            Ojo: este archivo es público; la clave solo evita clics accidentales de terceros.
window.PLUZ_CONFIG = { api: "https://asistente-plus-production.up.railway.app", demoKey: "pitch-pluz-0312" };
