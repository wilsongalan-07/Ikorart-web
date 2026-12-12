/**
 * Ikorart · copia del negocio en Google Drive (Apps Script de la hoja «Ikorart · Negocio»).
 *
 * Cómo se instala (una sola vez, ver scripts/LEEME-VPS.md → «Copia en Google Drive»):
 *   1. En Google Drive: Nuevo → Hojas de cálculo de Google. Ponle de nombre «Ikorart · Negocio».
 *   2. Extensiones → Apps Script. Borra lo que haya, pega TODO este archivo y guarda (icono del disquete).
 *   3. Arriba, elige la función «instalar» y pulsa Ejecutar. Google pide permiso: acepta (es tu propia hoja).
 *      Al terminar, el registro muestra la CLAVE. No la mandes por chat ni en capturas.
 *   4. Implementar → Nueva implementación → tipo «Aplicación web». Ejecutar como: Yo. Quién tiene acceso:
 *      Cualquier usuario. Implementar y copia la URL (termina en /exec).
 *   5. En el servidor: bash /opt/ikorart/scripts/negocio-vps.sh drive   (pega la URL y la CLAVE).
 *
 * El servidor manda cada 2 minutos los pedidos, el inventario, los gastos y las cuentas. Las pestañas que
 * llegan de la web se reescriben completas; NO escribas en ellas. Si la web falla, anota en «Pedidos sin web»
 * y «Gastos sin web»: cuando vuelva, el servidor las pasa a la web y marca la columna «Pasado a la web».
 * «Resumen» calcula cada mes con fórmulas de la propia hoja: funciona aunque el servidor esté apagado.
 */

var VINO = '#2a0011', CREMA = '#f8e6d2', CHAMPAN = '#e6cfa0';

// pestaña → columnas [clave que manda el servidor, título]
var TABLAS = {
  'Pedidos': [
    ['codigo', 'Código'], ['creado', 'Solicitado'], ['origen', 'Llegó por'], ['estado', 'Estado'], ['cliente_nombre', 'Cliente'],
    ['cliente_telefono', 'Teléfono'], ['recibe', 'Recibe'], ['ramo_nombre', 'Ramo'], ['cantidad', 'Cantidad'], ['color', 'Color'],
    ['extras', 'Personalización'], ['precio', 'Precio $'], ['descuento', 'Descuento $'], ['entrega', 'Entrega'], ['zona', 'Zona'],
    ['direccion', 'Dirección'], ['delivery_cobrado', 'Delivery cobrado $'], ['delivery_pagado', 'Pagado al motorizado $'],
    ['total', 'Total $'], ['para_fecha', 'Para el'], ['para_hora', 'Hora'], ['metodo', 'Cómo pagó'], ['monto_bs', 'Monto Bs'],
    ['tasa', 'Tasa'], ['referencia', 'Referencia'], ['pagado_el', 'Pagado el'], ['entregado_el', 'Entregado el'],
    ['tarjeta', 'Tarjeta'], ['nota', 'Notas'], ['cancelado_motivo', 'Motivo de cancelación'],
    ['mes_pago', 'Mes del pago'], ['cobrado', 'Cobrado'],
  ],
  'Clientes': [
    ['nombre', 'Cliente'], ['telefono', 'Teléfono'], ['usuario', 'Usuario'], ['compras', 'Compras'], ['gastado', 'Gastado $'],
    ['cancelados', 'Cancelados'], ['favorito', 'Ramo favorito'], ['primero', 'Primer pedido'], ['ultimo', 'Último pedido'],
  ],
  'Inventario': [
    ['codigo', 'Código'], ['nombre', 'Nombre'], ['grupo', 'Grupo'], ['color', 'Color'], ['unidad', 'Unidad'], ['stock', 'Stock'],
    ['minimo', 'Avisar con'], ['costo', 'Costo c/u $'], ['valor', 'Valor $'], ['reponer', 'Reponer'], ['activo', 'Activo'],
  ],
  'Movimientos': [
    ['fecha', 'Fecha'], ['insumo', 'Código'], ['motivo', 'Motivo'], ['cantidad', 'Cantidad'], ['costo_unit', 'Costo c/u $'],
    ['pedido', 'Pedido'], ['nota', 'Nota'],
  ],
  'Recetas': [['ramo', 'Ramo'], ['grupo', 'Grupo'], ['insumo', 'Código fijo'], ['cantidad', 'Cantidad']],
  'Gastos': [
    ['fecha', 'Fecha'], ['categoria', 'Categoría'], ['descripcion', 'Descripción'], ['monto', 'Monto $'], ['cuenta', 'Pagado con'],
    ['monto_bs', 'Monto Bs'], ['proveedor', 'Proveedor'], ['mes', 'Mes'],
  ],
  'Cuentas': [['nombre', 'Cuenta'], ['moneda', 'Moneda'], ['saldo_inicial', 'Saldo inicial'], ['entradas', 'Entró'], ['salidas', 'Salió'], ['saldo', 'Saldo']],
};

var TEXTO = ['codigo', 'cliente_telefono', 'telefono', 'referencia', 'mes_pago', 'mes', 'insumo', 'usuario', 'pedido'];

// lo que el equipo escribe a mano si la web no está
var SIN_WEB = {
  'Pedidos sin web': ['Fecha', 'Cliente', 'Teléfono', 'Ramo', 'Cantidad', 'Total $', 'Cómo pagó', 'Entrega', 'Zona', 'Delivery $', 'Para el', 'Estado', 'Notas', 'Pasado a la web'],
  'Gastos sin web': ['Fecha', 'Categoría', 'Descripción', 'Monto $', 'Pagado con', 'Proveedor', 'Pasado a la web'],
};

/* ------------------------------------------------------------------ instalación */
function instalar() {
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('CLAVE')) props.setProperty('CLAVE', Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8));
  var libro = SpreadsheetApp.getActiveSpreadsheet();
  libro.setSpreadsheetTimeZone('America/Caracas');
  libro.setSpreadsheetLocale('es_VE');
  hojaLeeme_(libro);
  Object.keys(TABLAS).forEach(function (n) { encabezado_(hoja_(libro, n), TABLAS[n].map(function (c) { return c[1]; }), false); });
  Object.keys(SIN_WEB).forEach(function (n) { encabezado_(hoja_(libro, n), SIN_WEB[n], true); });
  validaciones_(libro);
  resumen_(libro);
  var sobra = libro.getSheetByName('Hoja 1') || libro.getSheetByName('Sheet1');
  if (sobra && libro.getSheets().length > 1) libro.deleteSheet(sobra);
  Logger.log('Listo. CLAVE para el servidor (no la compartas): ' + props.getProperty('CLAVE'));
}

function hoja_(libro, nombre) {
  return libro.getSheetByName(nombre) || libro.insertSheet(nombre);
}

function encabezado_(h, titulos, aMano) {
  h.getRange(1, 1, 1, titulos.length).setValues([titulos])
    .setFontWeight('bold').setBackground(aMano ? CHAMPAN : VINO).setFontColor(aMano ? VINO : CREMA).setWrap(true).setVerticalAlignment('middle');
  h.setFrozenRows(1);
  h.setRowHeight(1, 36);
  if (h.getMaxColumns() > titulos.length + 2) h.deleteColumns(titulos.length + 3, h.getMaxColumns() - titulos.length - 2);
  h.setTabColor(aMano ? CHAMPAN : VINO);
}

function validaciones_(libro) {
  var p = libro.getSheetByName('Pedidos sin web');
  var lista = function (xs) { return SpreadsheetApp.newDataValidation().requireValueInList(xs, true).setAllowInvalid(true).build(); };
  p.getRange('A2:A').setNumberFormat('dd/mm/yyyy');
  p.getRange('K2:K').setNumberFormat('dd/mm/yyyy');
  p.getRange('C2:C').setNumberFormat('@');
  p.getRange('G2:G').setDataValidation(lista(['Pago Móvil', 'Zelle', 'Binance', 'Efectivo $', 'Efectivo Bs', 'Otro']));
  p.getRange('H2:H').setDataValidation(lista(['Pick-up', 'Delivery']));
  p.getRange('L2:L').setDataValidation(lista(['Pendiente', 'Pagado', 'Entregado', 'Cancelado']));
  var g = libro.getSheetByName('Gastos sin web');
  g.getRange('A2:A').setNumberFormat('dd/mm/yyyy');
  g.getRange('B2:B').setDataValidation(lista(['Flores e insumos', 'Empaque y papelería', 'Delivery', 'Transporte', 'Sueldos', 'Alquiler y servicios', 'Publicidad', 'Comisiones', 'Equipos', 'Otros']));
  g.getRange('E2:E').setDataValidation(lista(['Pago Móvil', 'Zelle', 'Binance', 'Efectivo $', 'Efectivo Bs', 'Otro']));
}

function col_(tabla, clave) {
  var i = TABLAS[tabla].map(function (c) { return c[0]; }).indexOf(clave);
  var n = i + 1, s = '';
  while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

/** Resumen por mes con fórmulas de la hoja (sirve sin el servidor). */
function resumen_(libro) {
  var h = hoja_(libro, 'Resumen');
  h.clear();
  h.getRange('A1:H1').setValues([['Mes', 'Vendido $', 'Gastos $', 'Motorizados $', 'Ganancia $', 'Margen', 'Resultado', 'Pedidos cobrados']]);
  h.getRange('A1:H1').setFontWeight('bold').setBackground(VINO).setFontColor(CREMA);
  h.setFrozenRows(1);
  var P = 'Pedidos!', mes = P + col_('Pedidos', 'mes_pago') + ':' + col_('Pedidos', 'mes_pago'), cob = P + col_('Pedidos', 'cobrado') + ':' + col_('Pedidos', 'cobrado');
  var tot = P + col_('Pedidos', 'total') + ':' + col_('Pedidos', 'total'), moto = P + col_('Pedidos', 'delivery_pagado') + ':' + col_('Pedidos', 'delivery_pagado');
  var gm = 'Gastos!' + col_('Gastos', 'mes') + ':' + col_('Gastos', 'mes'), gv = 'Gastos!' + col_('Gastos', 'monto') + ':' + col_('Gastos', 'monto');
  var filas = [];
  for (var i = 0; i < 24; i++) {
    var r = i + 2;
    filas.push([
      '=TEXT(EDATE(DATE(YEAR(TODAY()),MONTH(TODAY()),1),-' + i + '),"yyyy-mm")',
      // lo de la web + lo anotado a mano que aún no pasó a la web
      '=SUMIFS(' + tot + ',' + mes + ',A' + r + ',' + cob + ',"sí")+IFERROR(SUM(FILTER(\'Pedidos sin web\'!F2:F,TEXT(\'Pedidos sin web\'!A2:A,"yyyy-mm")=A' + r + ',\'Pedidos sin web\'!L2:L<>"Cancelado",\'Pedidos sin web\'!L2:L<>"Pendiente",\'Pedidos sin web\'!N2:N="")),0)',
      '=SUMIFS(' + gv + ',' + gm + ',A' + r + ')+IFERROR(SUM(FILTER(\'Gastos sin web\'!D2:D,TEXT(\'Gastos sin web\'!A2:A,"yyyy-mm")=A' + r + ',\'Gastos sin web\'!G2:G="")),0)',
      '=SUMIFS(' + moto + ',' + mes + ',A' + r + ',' + cob + ',"sí")',
      '=B' + r + '-C' + r + '-D' + r,
      '=IF(B' + r + '=0,"",E' + r + '/B' + r + ')',
      '=IF(AND(B' + r + '=0,C' + r + '+D' + r + '=0),"Sin movimiento",IF(E' + r + '>MAX(1,B' + r + '*0.02),"En ganancia",IF(E' + r + '>=-MAX(1,B' + r + '*0.02),"En tablas","Por debajo")))',
      '=COUNTIFS(' + mes + ',A' + r + ',' + cob + ',"sí")',
    ]);
  }
  h.getRange(2, 1, filas.length, 8).setFormulas(filas);
  h.getRange('B2:E25').setNumberFormat('$#,##0.00');
  h.getRange('F2:F25').setNumberFormat('0.0%');
  h.setColumnWidth(1, 90);
  h.setColumnWidths(2, 7, 120);
  var reglas = [
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('En ganancia').setBackground('#d8efe0').setFontColor('#1f5a3a').setRanges([h.getRange('G2:G25')]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('En tablas').setBackground('#f6ecd6').setFontColor('#6b4e12').setRanges([h.getRange('G2:G25')]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Por debajo').setBackground('#f8dcd3').setFontColor('#7a2a17').setRanges([h.getRange('G2:G25')]).build(),
  ];
  h.setConditionalFormatRules(reglas);
  libro.setActiveSheet(h);
  libro.moveActiveSheet(2);
}

function hojaLeeme_(libro) {
  var h = hoja_(libro, 'Léeme');
  h.clear();
  var t = [
    ['Ikorart · Negocio (copia de seguridad del panel)'],
    [''],
    ['· La web (panel.ikorart.com → Negocio) manda aquí sus datos cada 2 minutos.'],
    ['· Las pestañas vino (Pedidos, Clientes, Inventario, Movimientos, Recetas, Gastos, Cuentas) se reescriben solas: no escribas en ellas.'],
    ['· «Resumen» calcula cada mes con fórmulas de esta hoja: funciona aunque la web o el servidor estén apagados.'],
    ['· Si la web falla, anota las ventas en «Pedidos sin web» y los gastos en «Gastos sin web» (pestañas champán).'],
    ['  Cuando la web vuelva, el servidor las pasa solas y llena la columna «Pasado a la web». No borres esas filas.'],
    ['· Última copia recibida:'],
  ];
  h.getRange(1, 1, t.length, 1).setValues(t);
  h.getRange('A1').setFontSize(16).setFontWeight('bold').setFontColor(VINO);
  h.setColumnWidth(1, 900);
  libro.setActiveSheet(h);
  libro.moveActiveSheet(1);
}

/* ------------------------------------------------------------------ lo que llama el servidor */
function doPost(e) {
  var cuerpo;
  try { cuerpo = JSON.parse(e.postData.contents); } catch (err) { return salida_({ ok: false, error: 'json' }); }
  var clave = PropertiesService.getScriptProperties().getProperty('CLAVE');
  if (!clave || cuerpo.clave !== clave) return salida_({ ok: false, error: 'clave' });
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var libro = SpreadsheetApp.getActiveSpreadsheet();
    if (cuerpo.accion === 'volcar') volcar_(libro, cuerpo.tablas || {});
    if (cuerpo.importados) marcar_(libro, cuerpo.importados);
    libro.getSheetByName('Léeme').getRange('A9').setValue(Utilities.formatDate(new Date(), 'America/Caracas', 'dd/MM/yyyy HH:mm'));
    return salida_({ ok: true, pendientes: pendientes_(libro) });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return salida_({ ok: true, hoja: 'Ikorart · Negocio' });
}

function salida_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function volcar_(libro, tablas) {
  Object.keys(TABLAS).forEach(function (nombre) {
    var filas = tablas[nombre];
    if (!filas) return;
    var cols = TABLAS[nombre];
    var h = hoja_(libro, nombre);
    var datos = filas.map(function (f) { return cols.map(function (c) { var v = f[c[0]]; return v === null || v === undefined ? '' : v; }); });
    var viejas = h.getLastRow() - 1;
    if (viejas > 0) h.getRange(2, 1, viejas, cols.length).clearContent();
    // como texto: si no, la hoja vuelve fechas los meses («2026-12») y números los teléfonos (pierden el 0)
    cols.forEach(function (c, j) { if (TEXTO.indexOf(c[0]) >= 0) h.getRange(2, j + 1, Math.max(1, h.getMaxRows() - 1), 1).setNumberFormat('@'); });
    if (datos.length) {
      if (h.getMaxRows() < datos.length + 1) h.insertRowsAfter(h.getMaxRows(), datos.length + 1 - h.getMaxRows());
      h.getRange(2, 1, datos.length, cols.length).setValues(datos);
    }
  });
}

/** Filas escritas a mano que aún no pasaron a la web. */
function pendientes_(libro) {
  var out = {};
  Object.keys(SIN_WEB).forEach(function (nombre) {
    var h = libro.getSheetByName(nombre);
    out[nombre] = [];
    if (!h || h.getLastRow() < 2) return;
    var n = SIN_WEB[nombre].length;
    var valores = h.getRange(2, 1, h.getLastRow() - 1, n).getValues();
    valores.forEach(function (v, i) {
      if (v[n - 1] !== '' || v.slice(0, n - 1).join('') === '') return;
      var o = { fila: i + 2 };
      SIN_WEB[nombre].slice(0, n - 1).forEach(function (t, j) {
        o[t] = v[j] instanceof Date ? Utilities.formatDate(v[j], 'America/Caracas', 'yyyy-MM-dd') : v[j];
      });
      out[nombre].push(o);
    });
  });
  return out;
}

function marcar_(libro, importados) {
  Object.keys(importados).forEach(function (nombre) {
    var h = libro.getSheetByName(nombre);
    if (!h || !SIN_WEB[nombre]) return;
    var c = SIN_WEB[nombre].length;
    importados[nombre].forEach(function (x) { h.getRange(x.fila, c).setValue(x.texto); });
  });
}
