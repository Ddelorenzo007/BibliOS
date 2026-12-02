function formatDialogText(options) {
  if (typeof options === 'string') return options;
  const { message = '', detail = '' } = options || {};
  return detail ? `${message}\n\n${detail}` : message;
}

function normalizeOptions(optionsOrMessage, detail) {
  if (typeof optionsOrMessage === 'string') {
    return detail ? { message: optionsOrMessage, detail } : { message: optionsOrMessage };
  }
  return optionsOrMessage || {};
}

export async function showAlert(optionsOrMessage, detail) {
  const opts = normalizeOptions(optionsOrMessage, detail);
  if (window.nativeDialog?.message) {
    return await window.nativeDialog.message(opts);
  }
  window.alert(formatDialogText(opts));
  return true;
}

export async function showWarning(optionsOrMessage, detail) {
  const opts = normalizeOptions(optionsOrMessage, detail);
  if (window.nativeDialog?.warning) {
    return await window.nativeDialog.warning(opts);
  }
  window.alert(formatDialogText(opts));
  return true;
}

export async function showError(optionsOrMessage, detail) {
  const opts = normalizeOptions(optionsOrMessage, detail);
  if (window.nativeDialog?.error) {
    return await window.nativeDialog.error(opts);
  }
  window.alert(formatDialogText(opts));
  return true;
}

export async function showConfirm(optionsOrMessage, detail) {
  const opts = normalizeOptions(optionsOrMessage, detail);
  if (window.nativeDialog?.confirm) {
    return await window.nativeDialog.confirm(opts);
  }
  return window.confirm(formatDialogText(opts));
}
