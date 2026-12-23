// Va dentro de la hoja "Confirmaciones XV Gabriela": Extensiones > Apps Script.
// Recibe cada confirmación de la invitación y la escribe en la tabla.
function doPost(e) {
  const candado = LockService.getScriptLock();
  candado.waitLock(20000); // si dos personas confirman a la vez, una espera a la otra
  try {
    const datos = JSON.parse(e.postData.contents);
    const nombre = String(datos.nombre || '').trim().slice(0, 80);
    const mensaje = String(datos.mensaje || '').trim().slice(0, 300);
    if (!nombre) return texto('falta el nombre');

    const hoja = SpreadsheetApp.getActive().getSheetByName('Confirmaciones');
    const ultima = hoja.getLastRow();
    const yaEsta = ultima > 1 && hoja.getRange(2, 2, ultima - 1, 2).getValues()
      .some(f => String(f[0]) === nombre && String(f[1]) === mensaje);
    if (!yaEsta) {
      const fila = hoja.getRange(ultima + 1, 1, 1, 3);
      fila.setNumberFormats([['dd/mm/yyyy h:mm am/pm', '@', '@']]); // "@" es texto: nada se vuelve fórmula
      fila.setValues([[new Date(), nombre, mensaje]]);
      SpreadsheetApp.flush();
    }
    return texto('ok');
  } finally {
    candado.releaseLock();
  }
}

function texto(t) {
  return ContentService.createTextOutput(t).setMimeType(ContentService.MimeType.TEXT);
}
