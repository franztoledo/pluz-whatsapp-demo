// Pruebas de la lógica pura de app.js (sin navegador ni backend).
// Correr con:  node --test tests/logica.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../app.js');

test('API por defecto: mismo host, puerto 8000', () => {
  assert.equal(L.apiPorDefecto({ hostname: 'localhost' }), 'http://localhost:8000');
  assert.equal(L.apiPorDefecto({ hostname: '192.168.1.40' }), 'http://192.168.1.40:8000');
  assert.equal(L.apiPorDefecto({ hostname: '' }), 'http://localhost:8000'); // abierto como file://
  assert.equal(L.apiPorDefecto(undefined), 'http://localhost:8000');
});

test('?api= tiene prioridad y se valida', () => {
  assert.equal(L.resolverApi({ hostname: '192.168.1.40', search: '?api=http://10.0.0.5:9000/' }), 'http://10.0.0.5:9000');
  assert.equal(L.resolverApi({ hostname: '192.168.1.40', search: '?api=javascript:alert(1)' }), 'http://192.168.1.40:8000');
  assert.equal(L.resolverApi({ hostname: '192.168.1.40', search: '' }), 'http://192.168.1.40:8000');
});

test('prioridad de la API: ?api= > PLUZ_CONFIG.api > hostname:8000', () => {
  const loc = { hostname: 'pluz-simulador.onrender.com', search: '' };
  const cfg = { api: 'https://pluz-asistente.onrender.com/' };
  assert.equal(L.resolverApi(loc, cfg), 'https://pluz-asistente.onrender.com');
  assert.equal(L.resolverApi({ ...loc, search: '?api=http://localhost:8010' }, cfg), 'http://localhost:8010');
  assert.equal(L.resolverApi(loc, { api: '' }), 'http://pluz-simulador.onrender.com:8000');
  assert.equal(L.resolverApi(loc, { api: '  ' }), 'http://pluz-simulador.onrender.com:8000');
  assert.equal(L.resolverApi(loc, { api: 'ftp://x' }), 'http://pluz-simulador.onrender.com:8000');
  assert.equal(L.resolverApi(loc, undefined), 'http://pluz-simulador.onrender.com:8000');
  assert.equal(L.resolverApi(loc, { api: ' https://a.b/api ' }), 'https://a.b/api');
});

test('cabecerasDemo: X-Demo-Key solo si hay clave', () => {
  assert.deepEqual(L.cabecerasDemo({ demoKey: 'secreto' }), { 'X-Demo-Key': 'secreto' });
  assert.deepEqual(L.cabecerasDemo({ demoKey: ' secreto ' }), { 'X-Demo-Key': 'secreto' });
  assert.deepEqual(L.cabecerasDemo({ demoKey: '' }), {});
  assert.deepEqual(L.cabecerasDemo({ demoKey: '   ' }), {});
  assert.deepEqual(L.cabecerasDemo({}), {});
  assert.deepEqual(L.cabecerasDemo(undefined), {});
});

test('validarCelular acepta 9 dígitos que empiezan en 9', () => {
  assert.deepEqual(L.validarCelular('987654321'), { ok: true, valor: '987654321' });
  assert.deepEqual(L.validarCelular(' 987 654 321 '), { ok: true, valor: '987654321' });
  assert.deepEqual(L.validarCelular('987-654-321'), { ok: true, valor: '987654321' });
});

test('validarCelular rechaza con mensajes claros', () => {
  assert.match(L.validarCelular('').mensaje, /Ingresa/);
  assert.match(L.validarCelular(null).mensaje, /Ingresa/);
  assert.match(L.validarCelular('98765432').mensaje, /9 dígitos \(tiene 8\)/);
  assert.match(L.validarCelular('9876543210').mensaje, /tiene 10/);
  assert.match(L.validarCelular('887654321').mensaje, /empezar en 9/);
  assert.match(L.validarCelular('+51987654321').mensaje, /solo números/);
  assert.match(L.validarCelular('98765432a').mensaje, /solo números/);
});

test('quitarPrefijoDataUrl deja solo el base64', () => {
  const b64 = Buffer.from('hola imagen').toString('base64');
  assert.equal(L.quitarPrefijoDataUrl(`data:image/jpeg;base64,${b64}`), b64);
  assert.equal(L.quitarPrefijoDataUrl(`data:image/png;base64,${b64}`), b64);
  assert.equal(L.quitarPrefijoDataUrl(b64), b64);
  assert.equal(L.quitarPrefijoDataUrl('data:sin-coma'), '');
  assert.equal(L.quitarPrefijoDataUrl(null), '');
  const s = L.quitarPrefijoDataUrl(`data:image/jpeg;base64,${b64}`);
  assert.equal(Buffer.from(s, 'base64').toString(), 'hola imagen');
});

test('dimensionesMaximas: lado mayor ≤ 1024, sin agrandar', () => {
  assert.deepEqual(L.dimensionesMaximas(4032, 3024), { width: 1024, height: 768 });
  assert.deepEqual(L.dimensionesMaximas(3024, 4032), { width: 768, height: 1024 });
  assert.deepEqual(L.dimensionesMaximas(800, 600), { width: 800, height: 600 });
  assert.deepEqual(L.dimensionesMaximas(1024, 1024), { width: 1024, height: 1024 });
  assert.deepEqual(L.dimensionesMaximas(5000, 10), { width: 1024, height: 2 });
  assert.deepEqual(L.dimensionesMaximas(0, 0), { width: 1, height: 1 });
});

test('galería: 3 muestras con sus filtros', () => {
  assert.deepEqual(L.MUESTRAS.map((m) => [m.etiqueta, m.filtro]), [
    ['Fachada (buena)', null],
    ['Fachada (de noche)', 'brightness(0.25)'],
    ['Fachada (movida)', 'blur(8px)'],
  ]);
});

test('desplazarCoordenadas mueve poco (±0.0015°)', () => {
  const base = L.DISTRITOS['Los Olivos'];
  for (const r of [0, 0.5, 0.999]) {
    const p = L.desplazarCoordenadas(base.latitude, base.longitude, () => r);
    assert.ok(Math.abs(p.latitude - base.latitude) <= 0.0015 + 1e-9);
    assert.ok(Math.abs(p.longitude - base.longitude) <= 0.0015 + 1e-9);
  }
});

test('distritos: 3 opciones dentro de Lima', () => {
  assert.deepEqual(Object.keys(L.DISTRITOS), ['Los Olivos', 'Cercado de Lima', 'Huaral']);
  for (const d of Object.values(L.DISTRITOS)) {
    assert.ok(d.street && d.reference);
    assert.ok(d.latitude < -11.3 && d.latitude > -12.6, 'latitud en Lima');
    assert.ok(d.longitude < -76.6 && d.longitude > -77.4, 'longitud en Lima');
  }
});

test('extraerMapa detecta [mapa]', () => {
  assert.equal(L.extraerMapa('[mapa] Av. Las Palmeras 4821'), 'Av. Las Palmeras 4821');
  assert.equal(L.extraerMapa('[MAPA]: Jr. Ancash 1146'), 'Jr. Ancash 1146');
  assert.equal(L.extraerMapa('[mapa]'), '');
  assert.equal(L.extraerMapa('[mapa] -11.97, -77.07'), '-11.97, -77.07');
  assert.equal(L.extraerMapa('[mapa] - Jr. Ancash'), 'Jr. Ancash');
  assert.equal(L.extraerMapa('Hola [mapa] no'), null);
  assert.equal(L.extraerMapa(undefined), null);
});

test('extraerCodigo', () => {
  assert.equal(L.extraerCodigo('Tu código de visita es 4821.'), '4821');
  assert.equal(L.extraerCodigo('Código: *PZ-4821*'), 'PZ-4821');
  assert.equal(L.extraerCodigo('codigo de visita: ab12'), 'AB12');
  assert.equal(L.extraerCodigo('Sin código aquí'), null);
  assert.equal(L.extraerCodigo(''), null);
});

test('datosEnCamino desde tipo ON_THE_WAY', () => {
  const m = { de: 'pluz', texto: 'x', tipo: 'ON_THE_WAY', datos: { visitCode: '4821', etaMinutes: 15, technicianName: 'Luis Ramírez' } };
  const d = L.datosEnCamino(m);
  assert.deepEqual(d, { tecnico: 'Luis Ramírez', minutos: 15, codigo: '4821' });
  assert.equal(L.fraseEnCamino(d), 'Luis Ramírez viene en camino. Llegamos en unos 15 minutos.');
  // Datos incompletos: usa valores por defecto y el código del texto
  const d2 = L.datosEnCamino({ tipo: 'ON_THE_WAY', texto: 'Tu código de visita: 7310', datos: {} });
  assert.deepEqual(d2, { tecnico: 'El técnico', minutos: null, codigo: '7310' });
  assert.equal(L.fraseEnCamino(d2), 'El técnico viene en camino.');
});

test('datosEnCamino desde el texto "viene en camino"', () => {
  const d = L.datosEnCamino({ de: 'tecnico', texto: 'Hola María, tu técnico *Luis Ramírez* viene en camino. Llega en 20 min. Tu código de visita es *4821*.' });
  assert.deepEqual(d, { tecnico: 'Luis Ramírez', minutos: 20, codigo: '4821' });
  const d2 = L.datosEnCamino({ texto: 'El técnico viene en camino 🚐' });
  assert.equal(d2.tecnico, 'El técnico');
  assert.equal(d2.codigo, null);
  assert.equal(L.datosEnCamino({ texto: 'Hola, ¿confirmas tu dirección?' }), null);
  assert.equal(L.datosEnCamino(null), null);
});

test('indiceBotonesActivos: último con botones si el cliente no respondió', () => {
  const b = [{ id: 'x', label: 'X' }];
  assert.equal(L.indiceBotonesActivos([{ de: 'asistente', botones: b }, { de: 'cliente' }, { de: 'asistente', botones: b }]), 2);
  // Un aviso del sistema sin botones no apaga los botones anteriores
  assert.equal(L.indiceBotonesActivos([{ de: 'asistente', botones: b }, { de: 'tecnico', botones: [] }]), 0);
  // La tarjeta "en camino" de Pluz con [Estoy en casa] queda activa
  assert.equal(L.indiceBotonesActivos([{ de: 'asistente' }, { de: 'pluz', botones: [{ id: 'en_casa', label: 'Estoy en casa' }] }]), 1);
  // Si el cliente ya respondió, nada activo
  assert.equal(L.indiceBotonesActivos([{ de: 'asistente', botones: b }, { de: 'cliente' }]), -1);
  assert.equal(L.indiceBotonesActivos([]), -1);
});

test('formatearHora', () => {
  assert.equal(L.formatearHora('10:32'), '10:32');
  assert.equal(L.formatearHora('09:05:44'), '09:05');
  assert.equal(L.formatearHora(''), '');
  assert.match(L.formatearHora('2026-12-02T15:04:00'), /^15:04$/);
});

test('formatoWhatsApp escapa HTML y aplica negrita', () => {
  assert.equal(L.formatoWhatsApp('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');
  assert.equal(L.formatoWhatsApp('Código *4821*'), 'Código <b>4821</b>');
  assert.equal(L.formatoWhatsApp('hola _tú_ ya'), 'hola <i>tú</i> ya');
  assert.equal(L.formatoWhatsApp('mi_correo_x'), 'mi_correo_x');
});

test('mensajeDeError lee el formato {detail:{error,message}}', () => {
  assert.equal(L.mensajeDeError({ detail: { error: 'INVALID_PHONE', message: 'Teléfono inválido' } }, 422), 'Teléfono inválido');
  assert.equal(L.mensajeDeError({ detail: 'No encontrado' }, 404), 'No encontrado');
  assert.equal(L.mensajeDeError({ detail: [{ msg: 'field required' }] }, 422), 'field required');
  assert.match(L.mensajeDeError(null, 500), /500/);
});
