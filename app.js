/* Simulador de WhatsApp · demo hackatón Pluz Energía
 * JS sin frameworks. La lógica pura (validación, base64, tarjeta "en camino"…)
 * se exporta también para Node, así se puede probar sin navegador ni backend.
 */
'use strict';

const POLL_MS = 1500;
const STORAGE_KEY = 'pluzSimulador.v1';
const MUESTRA_FACHADA = 'muestras/fachada.jpg';
const LADO_MAXIMO = 1024;

/* Datos ficticios (calles y coordenadas inventadas, dentro de Lima). */
const DISTRITOS = {
  'Los Olivos': {
    street: 'Av. Las Palmeras 4821, Urb. Villa Sol',
    reference: 'Frente al parque Los Jazmines, casa de rejas verdes',
    latitude: -11.9705,
    longitude: -77.0712,
  },
  'Cercado de Lima': {
    street: 'Jr. Ancash 1146, Barrios Altos',
    reference: 'A dos cuadras de la Plaza Italia, portón marrón',
    latitude: -12.0478,
    longitude: -77.0219,
  },
  'Huaral': {
    street: 'Calle Los Naranjos 233, Urb. San Martín',
    reference: 'Al costado de la bodega El Triunfo',
    latitude: -11.4962,
    longitude: -77.2068,
  },
};
const DISTRITO_DEFECTO = 'Los Olivos';

/* Ejemplos de la galería: se generan en el navegador desde fachada.jpg. */
const MUESTRAS = [
  { id: 'buena', etiqueta: 'Fachada (buena)', filtro: null },
  { id: 'noche', etiqueta: 'Fachada (de noche)', filtro: 'brightness(0.25)' },
  { id: 'movida', etiqueta: 'Fachada (movida)', filtro: 'blur(8px)' },
];

/* ================= Lógica pura (testeable) ================= */

/** API por defecto: mismo host desde el que se abrió la página, puerto 8000. */
function apiPorDefecto(loc) {
  const host = loc && loc.hostname;
  return `http://${host || 'localhost'}:8000`;
}

const esUrlHttp = (u) => typeof u === 'string' && /^https?:\/\/[^\s]+$/.test(u.trim());
const sinBarraFinal = (u) => u.trim().replace(/\/+$/, '');

/** Prioridad: ?api= > PLUZ_CONFIG.api > http://{hostname}:8000. Valores no http(s) se ignoran. */
function resolverApi(loc, config) {
  try {
    const q = new URLSearchParams((loc && loc.search) || '').get('api');
    if (esUrlHttp(q)) return sinBarraFinal(q);
  } catch (e) { /* URL inválida */ }
  if (config && esUrlHttp(config.api)) return sinBarraFinal(config.api);
  return apiPorDefecto(loc);
}

/** Headers extra para el menú del presentador: X-Demo-Key si hay demoKey. */
function cabecerasDemo(config) {
  const clave = config && typeof config.demoKey === 'string' ? config.demoKey.trim() : '';
  return clave ? { 'X-Demo-Key': clave } : {};
}

/** Valida un celular peruano: 9 dígitos y empieza en 9. Acepta espacios/guiones. */
function validarCelular(valor) {
  const limpio = String(valor == null ? '' : valor).replace(/[\s-]/g, '');
  if (!limpio) return { ok: false, mensaje: 'Ingresa el número de celular.' };
  if (!/^\d+$/.test(limpio)) return { ok: false, mensaje: 'Usa solo números (sin +51 ni letras).' };
  if (limpio.length !== 9) {
    return { ok: false, mensaje: `El celular debe tener 9 dígitos (tiene ${limpio.length}).` };
  }
  if (limpio[0] !== '9') return { ok: false, mensaje: 'El celular debe empezar en 9.' };
  return { ok: true, valor: limpio };
}

/** "data:image/jpeg;base64,AAAA" → "AAAA". Si no tiene prefijo, lo devuelve igual. */
function quitarPrefijoDataUrl(dataUrl) {
  const s = String(dataUrl || '');
  if (!s.startsWith('data:')) return s;
  const coma = s.indexOf(',');
  return coma === -1 ? '' : s.slice(coma + 1);
}

/** Escala (sin agrandar) para que el lado mayor sea como máximo `max`. */
function dimensionesMaximas(ancho, alto, max = LADO_MAXIMO) {
  const w = Math.max(1, Math.round(ancho || 1));
  const h = Math.max(1, Math.round(alto || 1));
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** Pequeño desplazamiento (±~150 m) para simular que el GPS no es exacto. */
function desplazarCoordenadas(lat, lon, rnd = Math.random) {
  const d = () => (rnd() - 0.5) * 0.003;
  return {
    latitude: Number((lat + d()).toFixed(6)),
    longitude: Number((lon + d()).toFixed(6)),
  };
}

/** Si el texto empieza con "[mapa]", devuelve la dirección; si no, null. */
function extraerMapa(texto) {
  const m = /^\s*\[mapa\]\s*(?::\s*|[-–]\s+)?/i.exec(String(texto || ''));
  if (!m) return null;
  return String(texto).slice(m[0].length).trim();
}

/** Extrae el código de visita (debe tener al menos un dígito): "código de visita: 4821", "código *PZ-4821*". */
function extraerCodigo(texto) {
  const t = String(texto || '').replace(/[*_]/g, '');
  const m = /c[óo]digo(?:\s+de\s+visita)?(?:\s+es)?\s*[:：]?\s*((?=[A-Z-]*\d)[A-Z0-9][A-Z0-9-]{2,})(?![\p{L}\d])/iu.exec(t);
  return m ? m[1].toUpperCase() : null;
}

/**
 * Datos de la tarjeta "en camino", o null si el mensaje no lo es.
 * Fuente 1: tipo "ON_THE_WAY" con datos {visitCode, etaMinutes, technicianName}.
 * Fuente 2: el texto contiene "viene en camino" (código, técnico y minutos por regex).
 */
function datosEnCamino(m) {
  if (!m) return null;
  const texto = String(m.texto || '');
  const d = m.datos || m.data || {};
  if (m.tipo === 'ON_THE_WAY') {
    const min = Number(d.etaMinutes);
    return {
      tecnico: String(d.technicianName || '').trim() || 'El técnico',
      minutos: Number.isFinite(min) && min > 0 ? Math.round(min) : null,
      codigo: d.visitCode != null && d.visitCode !== '' ? String(d.visitCode) : extraerCodigo(texto),
    };
  }
  const limpio = texto.replace(/[*_]/g, '');
  if (!/viene en camino/i.test(limpio)) return null;
  const nombre = /([A-ZÁÉÍÓÚÑ][\p{L}]+(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}]+){0,2})\s+viene en camino/u.exec(limpio);
  const min = /(\d{1,3})\s*min/i.exec(limpio);
  return {
    tecnico: nombre ? nombre[1] : 'El técnico',
    minutos: min ? Number(min[1]) : null,
    codigo: extraerCodigo(limpio),
  };
}

/** "{técnico} viene en camino. Llegamos en unos {N} minutos." */
function fraseEnCamino(d) {
  let s = `${d.tecnico} viene en camino.`;
  if (d.minutos) s += ` Llegamos en unos ${d.minutos} minutos.`;
  return s;
}

/**
 * Índice del mensaje cuyos botones están activos: el último mensaje del
 * asistente/Pluz/técnico con botones, siempre que el cliente no haya
 * respondido después. -1 si ninguno.
 */
function indiceBotonesActivos(mensajes) {
  for (let i = mensajes.length - 1; i >= 0; i--) {
    const m = mensajes[i];
    if (!m) continue;
    if (m.de === 'cliente') return -1;
    if (Array.isArray(m.botones) && m.botones.length) return i;
  }
  return -1;
}

/** Hora legible: "10:32" se deja igual; ISO se formatea HH:MM. */
function formatearHora(hora) {
  if (!hora) return '';
  const s = String(hora);
  if (/^\d{1,2}:\d{2}/.test(s)) return s.slice(0, 5);
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Escapa HTML y aplica *negrita* y _cursiva_ al estilo WhatsApp. */
function formatoWhatsApp(texto) {
  const esc = String(texto == null ? '' : texto)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  return esc
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,;:!?)]|$)/g, '$1<i>$2</i>');
}

/** Mensaje de error legible desde una respuesta FastAPI. */
function mensajeDeError(cuerpo, status) {
  const d = cuerpo && cuerpo.detail;
  if (d && typeof d === 'object' && !Array.isArray(d) && d.message) return d.message;
  if (typeof d === 'string') return d;
  if (Array.isArray(d) && d[0] && d[0].msg) return d[0].msg;
  return `El asistente respondió con un error (${status}).`;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DISTRITOS, MUESTRAS, apiPorDefecto, resolverApi, cabecerasDemo, validarCelular, quitarPrefijoDataUrl,
    dimensionesMaximas, desplazarCoordenadas, extraerMapa, extraerCodigo, datosEnCamino,
    fraseEnCamino, indiceBotonesActivos, formatearHora, formatoWhatsApp, mensajeDeError,
  };
}

/* ================= Imágenes (solo navegador) ================= */

function cargarImagen(src) {
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => mal(new Error(`No se pudo cargar ${String(src).slice(0, 60)}`));
    img.src = src;
  });
}

const soportaFiltroCanvas = () =>
  typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;

/** Dibuja la imagen (≤1024 px), con un filtro opcional, y devuelve un data URL JPEG. */
function imagenAJpeg(img, filtro) {
  const { width, height } = dimensionesMaximas(img.naturalWidth || img.width, img.naturalHeight || img.height);
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  if (filtro && soportaFiltroCanvas()) {
    // Se dibuja encima de la imagen nítida para que el desenfoque no deje bordes negros.
    ctx.filter = filtro;
    ctx.drawImage(img, 0, 0, width, height);
    ctx.filter = 'none';
  } else if (filtro && filtro.startsWith('brightness')) {
    // Respaldo (Safari antiguo): oscurecer = capa negra al 75 %.
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, width, height);
  } else if (filtro && filtro.startsWith('blur')) {
    // Respaldo: reducir y volver a ampliar suaviza como un desenfoque.
    const p = document.createElement('canvas');
    p.width = Math.max(1, Math.round(width / 14)); p.height = Math.max(1, Math.round(height / 14));
    p.getContext('2d').drawImage(c, 0, 0, p.width, p.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(p, 0, 0, width, height);
  }
  return c.toDataURL('image/jpeg', 0.85);
}

function leerArchivoComoDataUrl(archivo) {
  return new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => mal(r.error || new Error('No se pudo leer el archivo'));
    r.readAsDataURL(archivo);
  });
}

/* ================= Interfaz (solo en el navegador) ================= */

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', iniciar);
}

function iniciar() {
  const CONFIG = (typeof window !== 'undefined' && window.PLUZ_CONFIG) || {};
  const API = resolverApi(location, CONFIG);
  const $ = (id) => document.getElementById(id);
  const el = {
    vistaForm: $('vistaForm'), vistaChat: $('vistaChat'),
    form: $('formSolicitud'), nombre: $('inNombre'), celular: $('inCelular'), distrito: $('inDistrito'),
    errCelular: $('errCelular'), errGeneral: $('errGeneral'), preview: $('direccionPreview'),
    btnSimular: $('btnSimular'),
    btnVolver: $('btnVolver'), btnMas: $('btnMas'), menuPres: $('menuPresentador'),
    cuerpo: $('waCuerpo'), lista: $('listaMensajes'), escribiendo: $('escribiendo'), aviso: $('avisoChat'),
    formMsg: $('formMensaje'), inMsg: $('inMensaje'), btnEnviar: $('btnEnviar'),
    btnClip: $('btnClip'), menu: $('menuAdjuntar'), btnUbicacion: $('btnUbicacion'), btnFoto: $('btnFoto'),
    inFoto: $('inFoto'), galeria: $('hojaGaleria'), galeriaGrid: $('galeriaGrid'),
    btnSubir: $('btnSubir'), btnCerrarGaleria: $('btnCerrarGaleria'),
    reloj: $('reloj'),
  };

  const estado = {
    telefono: null,
    distrito: DISTRITO_DEFECTO,
    firma: '',          // para no redibujar si nada cambió
    cantidad: 0,        // nº de mensajes dibujados (para el scroll)
    esperando: false,   // esperando respuesta de /inbound
    ocupado: 0,         // llamadas en curso que muestran "escribiendo…"
    pendiente: null,    // mensaje del cliente aún no confirmado por el servidor
    cantidadAlEnviar: 0,
    pollTimer: null,
    pidiendo: false,
    otraVez: false,
    generacion: 0,      // invalida respuestas de una conversación anterior
  };
  let ultimaConv = null;

  ajustarAlTeclado();

  /* ---------- Reloj del celular (solo desktop) ---------- */
  const tic = () => {
    el.reloj.textContent = new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
  };
  tic(); setInterval(tic, 15000);

  /* ---------- Formulario ---------- */
  for (const nombre of Object.keys(DISTRITOS)) {
    const o = document.createElement('option');
    o.value = nombre; o.textContent = nombre;
    el.distrito.appendChild(o);
  }

  const guardado = leerGuardado();
  el.nombre.value = guardado.name || '';
  el.celular.value = guardado.phone || '';
  el.distrito.value = DISTRITOS[guardado.district] ? guardado.district : DISTRITO_DEFECTO;
  mostrarDireccion();

  el.distrito.addEventListener('change', mostrarDireccion);
  el.celular.addEventListener('input', () => {
    if (el.celular.classList.contains('invalido')) marcarCelular(validarCelular(el.celular.value));
  });
  el.celular.addEventListener('blur', () => {
    if (el.celular.value.trim()) marcarCelular(validarCelular(el.celular.value));
  });

  function mostrarDireccion() {
    const d = DISTRITOS[el.distrito.value];
    el.preview.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = d.street;
    el.preview.append('📍 ', b, document.createElement('br'), `${el.distrito.value} · Ref.: ${d.reference}`);
  }

  function marcarCelular(r) {
    el.celular.classList.toggle('invalido', !r.ok);
    el.errCelular.textContent = r.ok ? '' : r.mensaje;
    return r.ok;
  }

  el.form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    el.errGeneral.textContent = '';
    const nombre = el.nombre.value.trim();
    const v = validarCelular(el.celular.value);
    if (!nombre) {
      el.errGeneral.textContent = 'Ingresa el nombre del cliente.';
      el.nombre.focus();
      if (!v.ok) marcarCelular(v);
      return;
    }
    if (!marcarCelular(v)) { el.celular.focus(); return; }

    const distrito = el.distrito.value;
    const d = DISTRITOS[distrito];
    guardar({ name: nombre, phone: v.valor, district: distrito });

    el.btnSimular.disabled = true;
    el.btnSimular.textContent = 'Enviando solicitud…';
    try {
      const r = await fetch(`${API}/api/v1/assistant/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: nombre,
          customerPhone: v.valor,
          street: d.street,
          reference: d.reference,
          district: distrito,
          latitude: d.latitude,
          longitude: d.longitude,
        }),
      });
      if (!r.ok) {
        const cuerpo = await r.json().catch(() => null);
        const msg = mensajeDeError(cuerpo, r.status);
        if (r.status === 422) marcarCelular({ ok: false, mensaje: msg });
        else el.errGeneral.textContent = msg;
        return;
      }
      abrirChat(v.valor, distrito);
    } catch (e) {
      el.errGeneral.textContent = 'No se pudo conectar con el asistente. Revisa que esté encendido y en la misma red.';
      console.warn(`[Presentador] No hay conexión con ${API}`, e);
    } finally {
      el.btnSimular.disabled = false;
      el.btnSimular.textContent = 'Simular solicitud';
    }
  });

  /* ---------- Navegación ---------- */
  function abrirChat(telefono, distrito) {
    estado.generacion++;
    Object.assign(estado, {
      telefono, distrito, firma: '', cantidad: 0, esperando: false, ocupado: 0,
      pendiente: null, pidiendo: false, otraVez: false,
    });
    ultimaConv = null;
    el.lista.innerHTML = '';
    mostrarAviso(null);
    pintarEscribiendo();
    el.vistaForm.classList.remove('activa');
    el.vistaChat.classList.add('activa');
    refrescar();
    clearInterval(estado.pollTimer);
    estado.pollTimer = setInterval(refrescar, POLL_MS);
  }

  function volverAlFormulario() {
    clearInterval(estado.pollTimer);
    estado.pollTimer = null;
    estado.generacion++;
    estado.telefono = null;
    cerrarMenus();
    el.galeria.hidden = true;
    el.vistaChat.classList.remove('activa');
    el.vistaForm.classList.add('activa');
  }
  el.btnVolver.addEventListener('click', volverAlFormulario);

  /* ---------- Conversación (siempre desde GET) ---------- */
  async function refrescar() {
    if (!estado.telefono) return;
    if (estado.pidiendo) { estado.otraVez = true; return; } // al terminar la actual, pide de nuevo
    const gen = estado.generacion;
    estado.pidiendo = true;
    try {
      const r = await fetch(`${API}/api/v1/whatsapp/conversations/${encodeURIComponent(estado.telefono)}`, { cache: 'no-store' });
      if (gen !== estado.generacion) return;
      if (!r.ok) {
        const cuerpo = await r.json().catch(() => null);
        throw new Error(mensajeDeError(cuerpo, r.status));
      }
      const conv = await r.json();
      if (gen !== estado.generacion) return;
      if (avisoOrigen === 'conexion') mostrarAviso(null);
      pintarConversacion(conv);
    } catch (e) {
      if (gen !== estado.generacion) return;
      mostrarAviso('Sin conexión con el asistente · reintentando…');
      if (!(e instanceof TypeError)) console.warn('[Presentador] Error al leer la conversación:', e.message);
    } finally {
      if (gen === estado.generacion) {
        estado.pidiendo = false;
        if (estado.otraVez) { estado.otraVez = false; refrescar(); }
      }
    }
  }

  function pintarConversacion(conv) {
    ultimaConv = conv;
    const mensajes = Array.isArray(conv && conv.messages) ? conv.messages : [];

    // Si el servidor ya registró el mensaje del cliente, quitamos el provisional
    if (estado.pendiente && mensajes.length > estado.cantidadAlEnviar) estado.pendiente = null;

    const firma = JSON.stringify([mensajes, estado.pendiente, estado.esperando]);
    if (firma === estado.firma) return;
    estado.firma = firma;

    const activo = estado.esperando ? -1 : indiceBotonesActivos(mensajes);
    const frag = document.createDocumentFragment();
    mensajes.forEach((m, i) => frag.appendChild(crearFila(m, i === activo)));
    if (estado.pendiente) {
      frag.appendChild(crearFila({ de: 'cliente', texto: estado.pendiente, hora: '' }, false, true));
    }
    el.lista.replaceChildren(frag);

    const total = mensajes.length + (estado.pendiente ? 1 : 0);
    if (total > estado.cantidad) bajarAlFinal();
    estado.cantidad = total;
  }

  function crearFila(m, botonesActivos, pendiente = false) {
    const de = m.de || 'asistente';
    const lado = de === 'cliente' ? 'der' : 'izq';
    const botones = lado === 'izq' && Array.isArray(m.botones) ? m.botones : [];
    const enCamino = lado === 'izq' ? datosEnCamino(m) : null;

    const fila = document.createElement('div');
    fila.className = `fila ${lado}${botones.length || enCamino ? ' ancha' : ''}`;

    const burbuja = document.createElement('div');
    burbuja.className = `burbuja ${lado}${pendiente ? ' pendiente' : ''}`;

    if (de === 'pluz' || de === 'tecnico') {
      const et = document.createElement('span');
      et.className = `etiqueta ${de}`;
      et.textContent = de === 'pluz' ? 'Pluz' : 'Técnico';
      burbuja.appendChild(et);
    }

    const direccion = extraerMapa(m.texto);
    if (enCamino) {
      burbuja.appendChild(crearTarjetaEnCamino(enCamino));
    } else if (direccion !== null) {
      const mapa = document.createElement('div');
      mapa.className = 'mapa';
      mapa.innerHTML = '<div class="mapa-img"></div><div class="mapa-texto"><b>Ubicación</b><span></span></div>';
      mapa.querySelector('.mapa-texto span').textContent = direccion || 'Ubicación compartida';
      burbuja.appendChild(mapa);
    } else {
      const t = document.createElement('span');
      t.innerHTML = formatoWhatsApp(m.texto);
      burbuja.appendChild(t);
    }

    const hora = document.createElement('span');
    hora.className = 'hora';
    hora.textContent = pendiente ? '🕓' : formatearHora(m.hora);
    if (de === 'cliente' && !pendiente) {
      const ch = document.createElement('span');
      ch.className = 'check'; ch.textContent = '✓✓';
      hora.appendChild(ch);
    }
    burbuja.appendChild(hora);
    fila.appendChild(burbuja);

    if (botones.length) {
      const cont = document.createElement('div');
      cont.className = 'botones';
      for (const b of botones) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'boton-resp';
        btn.textContent = b.label;
        btn.disabled = !botonesActivos;
        if (botonesActivos) btn.addEventListener('click', () => enviar({ buttonId: b.id }, b.label));
        cont.appendChild(btn);
      }
      fila.appendChild(cont);
    }
    return fila;
  }

  function crearTarjetaEnCamino(d) {
    const t = document.createElement('div');
    t.className = 'encamino';
    t.innerHTML = `
      <svg viewBox="0 0 280 130" role="img" aria-label="Ruta del técnico">
        <rect width="280" height="130" fill="#e8efe4"/>
        <path d="M0 40 H280 M0 96 H280 M70 0 V130 M178 0 V130" stroke="#fff" stroke-width="9"/>
        <path d="M0 122 L120 0" stroke="#fde7a8" stroke-width="7"/>
        <rect x="196" y="8" width="62" height="24" rx="4" fill="#cfe3c4"/>
        <rect x="88" y="54" width="34" height="28" rx="4" fill="#d9e2ea"/>
        <path d="M34 104 C70 104 70 96 70 70 S98 40 140 40 S178 50 178 70 S196 92 226 86"
              fill="none" stroke="#1a73e8" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="34" cy="104" r="7" fill="#fff" stroke="#1a73e8" stroke-width="4"/>
        <g transform="translate(226 86)">
          <path d="M0 0 C-4 -9 -12 -14 -12 -23 A12 12 0 0 1 12 -23 C12 -14 4 -9 0 0Z" fill="#ea4335"/>
          <circle cx="0" cy="-23" r="4.5" fill="#fff"/>
        </g>
      </svg>
      <p class="encamino-texto"></p>`;
    t.querySelector('.encamino-texto').textContent = fraseEnCamino(d);
    if (d.codigo) {
      const c = document.createElement('div');
      c.className = 'codigo-visita';
      c.innerHTML = '<span>Tu código de visita</span><strong></strong><small>Dale este código al técnico cuando llegue.</small>';
      c.querySelector('strong').textContent = d.codigo;
      t.appendChild(c);
    }
    return t;
  }

  function bajarAlFinal() {
    requestAnimationFrame(() => { el.cuerpo.scrollTop = el.cuerpo.scrollHeight; });
  }

  // Aviso discreto. origen: 'conexion' (lo limpia el polling al volver) | 'envio' (se borra a los 6 s)
  let avisoOrigen = null, avisoTimer = null;
  function mostrarAviso(texto, origen = 'conexion') {
    clearTimeout(avisoTimer);
    avisoOrigen = texto ? origen : null;
    el.aviso.hidden = !texto;
    el.aviso.textContent = texto || '';
    if (texto && origen === 'envio') avisoTimer = setTimeout(() => mostrarAviso(null), 6000);
  }

  // "escribiendo…" se ve mientras haya alguna llamada en curso (mensaje o menú de presentador).
  function ocupar(delta) {
    estado.ocupado = Math.max(0, estado.ocupado + delta);
    pintarEscribiendo();
  }
  function pintarEscribiendo() {
    const visible = estado.ocupado > 0;
    el.escribiendo.hidden = !visible;
    el.btnEnviar.disabled = estado.esperando;
    if (visible) bajarAlFinal();
  }

  /* ---------- Envío a /inbound ---------- */
  async function enviar(datos, textoVisible) {
    if (!estado.telefono || estado.esperando) return;
    const gen = estado.generacion;
    estado.esperando = true;
    estado.pendiente = textoVisible || null;
    estado.cantidadAlEnviar = ultimaConv && Array.isArray(ultimaConv.messages) ? ultimaConv.messages.length : 0;
    ocupar(+1);
    // Redibuja de inmediato con lo último conocido (botones desactivados + mensaje provisional)
    if (ultimaConv) pintarConversacion(ultimaConv);

    try {
      const r = await fetch(`${API}/api/v1/whatsapp/inbound`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: estado.telefono, ...datos }),
      });
      if (gen !== estado.generacion) return;
      if (!r.ok) {
        const cuerpo = await r.json().catch(() => null);
        throw new Error(mensajeDeError(cuerpo, r.status));
      }
      if (avisoOrigen === 'envio') mostrarAviso(null);
    } catch (e) {
      if (gen !== estado.generacion) return;
      // Devuelve el texto al campo para reintentar con un toque
      if (datos.text && !el.inMsg.value) el.inMsg.value = datos.text;
      mostrarAviso(e instanceof TypeError
        ? 'No se pudo enviar · el asistente no responde'
        : 'No se pudo procesar el mensaje', 'envio');
      console.warn('[Presentador] Error en /inbound:', e.message);
    } finally {
      if (gen === estado.generacion) {
        estado.esperando = false;
        estado.pendiente = null;
        ocupar(-1);
        if (ultimaConv) pintarConversacion(ultimaConv); // quita el provisional y reactiva botones
        refrescar();
      }
    }
  }

  el.formMsg.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const texto = el.inMsg.value.trim();
    if (!texto || estado.esperando) return;
    el.inMsg.value = '';
    enviar({ text: texto }, texto);
    el.inMsg.focus(); // mantiene el teclado abierto en el celular
  });

  /* ---------- Menús ---------- */
  function cerrarMenus() { el.menu.hidden = true; el.menuPres.hidden = true; }
  el.btnClip.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const abrir = el.menu.hidden;
    cerrarMenus();
    el.menu.hidden = !abrir;
  });
  el.btnMas.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const abrir = el.menuPres.hidden;
    cerrarMenus();
    el.menuPres.hidden = !abrir;
  });
  document.addEventListener('click', (ev) => {
    if (!el.menu.contains(ev.target) && !el.menuPres.contains(ev.target)) cerrarMenus();
  });

  /* ---------- Menú de presentador ---------- */
  el.menuPres.querySelectorAll('[data-accion]').forEach((btn) => {
    btn.addEventListener('click', () => accionPresentador(btn.dataset.accion));
  });

  async function accionPresentador(accion) {
    cerrarMenus();
    if (!estado.telefono) return;
    const tel = encodeURIComponent(estado.telefono);
    const rutas = {
      vispera: `/api/v1/assistant/rounds/day-before?phone=${tel}`,
      saltar: `/api/v1/assistant/demo/visit-today?phone=${tel}`,
      visita: `/api/v1/assistant/rounds/visit-day?phone=${tel}`,
      reset: '/api/v1/assistant/reset',
    };
    if (!rutas[accion]) return;
    if (accion === 'reset' && !window.confirm('¿Reiniciar la demo? Se borran las conversaciones.')) return;

    const gen = estado.generacion;
    const conEscribiendo = accion !== 'reset';
    if (conEscribiendo) ocupar(+1);
    try {
      const r = await fetch(API + rutas[accion], { method: 'POST', headers: cabecerasDemo(CONFIG) });
      if (!r.ok) {
        const cuerpo = await r.json().catch(() => null);
        const err = new Error(mensajeDeError(cuerpo, r.status));
        err.status = r.status;
        throw err;
      }
      if (accion === 'reset') volverAlFormulario();
    } catch (e) {
      if (gen === estado.generacion) {
        mostrarAviso(e.status === 404 ? 'Esta opción no está disponible en el asistente' : 'No se pudo ejecutar la acción', 'envio');
      }
      console.warn(`[Presentador] Falló "${accion}":`, e.message);
    } finally {
      if (conEscribiendo && gen === estado.generacion) {
        ocupar(-1);
        refrescar();
      }
    }
  }

  /* ---------- Adjuntar: ubicación ---------- */
  el.btnUbicacion.addEventListener('click', () => {
    cerrarMenus();
    const d = DISTRITOS[estado.distrito] || DISTRITOS[DISTRITO_DEFECTO];
    const loc = desplazarCoordenadas(d.latitude, d.longitude);
    enviar({ location: loc }, `[mapa] ${d.street}, ${estado.distrito}`);
  });

  /* ---------- Adjuntar: foto (galería de ejemplo) ---------- */
  let muestrasPromesa = null; // se generan una sola vez

  function prepararMuestras() {
    if (!muestrasPromesa) {
      muestrasPromesa = cargarImagen(MUESTRA_FACHADA)
        .then((img) => MUESTRAS.map((mu) => ({ ...mu, dataUrl: imagenAJpeg(img, mu.filtro) })))
        .catch(() => {
          console.warn(`[Presentador] No se encontró ${MUESTRA_FACHADA}. La galería solo mostrará "Subir desde mi dispositivo". ` +
            'Pon ahí una foto de fachada propia, de día, sin personas ni número de casa visibles.');
          return [];
        });
    }
    return muestrasPromesa;
  }
  // Se precargan en segundo plano para que la galería abra al instante.
  setTimeout(prepararMuestras, 300);

  el.btnFoto.addEventListener('click', async () => {
    cerrarMenus();
    el.galeria.hidden = false;
    el.galeriaGrid.replaceChildren(...MUESTRAS.map((mu) => crearItemGaleria(mu.etiqueta, null)));
    const muestras = await prepararMuestras();
    if (el.galeria.hidden) return;
    el.galeriaGrid.replaceChildren(...muestras.map((mu) => {
      const b = crearItemGaleria(mu.etiqueta, mu.dataUrl);
      b.addEventListener('click', () => {
        cerrarGaleria();
        enviarFoto(mu.dataUrl);
      });
      return b;
    }));
  });

  function crearItemGaleria(etiqueta, dataUrl) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'galeria-item';
    b.disabled = !dataUrl;
    b.innerHTML = '<div class="miniatura"></div><span></span>';
    const mini = b.querySelector('.miniatura');
    if (dataUrl) mini.style.backgroundImage = `url("${dataUrl}")`;
    else mini.classList.add('cargando');
    b.querySelector('span').textContent = etiqueta;
    return b;
  }

  function cerrarGaleria() { el.galeria.hidden = true; }
  el.btnCerrarGaleria.addEventListener('click', cerrarGaleria);
  el.galeria.addEventListener('click', (ev) => { if (ev.target === el.galeria) cerrarGaleria(); });

  el.btnSubir.addEventListener('click', () => {
    el.inFoto.value = '';
    el.inFoto.click();
  });

  el.inFoto.addEventListener('change', async () => {
    const archivo = el.inFoto.files && el.inFoto.files[0];
    if (!archivo) return;
    cerrarGaleria();
    try {
      const original = await leerArchivoComoDataUrl(archivo);
      const img = await cargarImagen(original);
      enviarFoto(imagenAJpeg(img, null));
    } catch (e) {
      mostrarAviso('No se pudo leer la imagen', 'envio');
      console.warn('[Presentador] Imagen no válida:', e.message);
    }
  });

  function enviarFoto(dataUrlJpeg) {
    // Sin imageType: el asistente sabe qué foto pidió.
    enviar({ imageBase64: quitarPrefijoDataUrl(dataUrlJpeg) }, '📷 Foto');
  }

  /* ---------- Teclado en el celular ---------- */
  function ajustarAlTeclado() {
    const vv = window.visualViewport;
    if (!vv) return;
    const raiz = document.documentElement;
    const ajustar = () => {
      raiz.style.setProperty('--app-h', `${Math.round(vv.height)}px`);
      raiz.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
      raiz.classList.toggle('teclado', window.innerHeight - vv.height > 120);
      if (document.activeElement === el.inMsg) bajarAlFinal();
    };
    vv.addEventListener('resize', ajustar);
    vv.addEventListener('scroll', ajustar);
    ajustar();
  }
}

/* ---------- localStorage (con try/catch) ---------- */
function leerGuardado() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) {
    return {};
  }
}
function guardar(datos) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(datos)); } catch (e) { /* modo privado, cuota, etc. */ }
}
