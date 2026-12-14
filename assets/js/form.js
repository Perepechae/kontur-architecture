/** Demo only: never fetch, log, serialize or persist form values. */
export function initContactForm() {
  const form = document.querySelector('#contact-form');
  if (!form) return;
  const fields = [...form.querySelectorAll('input, textarea')];
  const summary = form.querySelector('#form-errors');
  const exampleStatus = form.querySelector('#example-status');
  const exampleNotice = form.querySelector('#example-notice');
  const exampleButton = form.querySelector('[data-fill-example]');
  let submitted = false;

  function messageFor(field) {
    const value = field.value.trim();
    if (field.id === 'name' && !value) return 'Введите имя';
    if (field.id === 'email' && (!value || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || field.validity.typeMismatch)) return 'Укажите корректный email';
    if (field.id === 'message' && !value) return 'Добавьте краткое описание';
    return '';
  }
  function validate(field) {
    const error = messageFor(field);
    const element = document.getElementById(`${field.id}-error`);
    field.setAttribute('aria-invalid', String(Boolean(error)));
    element.textContent = error;
    element.hidden = !error;
    return !error;
  }
  function clear() {
    form.reset();
    submitted = false;
    summary.hidden = true;
    exampleStatus.textContent = '';
    exampleNotice.hidden = true;
    exampleButton.hidden = false;
    fields.forEach(field => {
      field.removeAttribute('aria-invalid');
      const error = document.getElementById(`${field.id}-error`);
      error.textContent = '';
      error.hidden = true;
    });
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    submitted = true;
    const validity = fields.map(validate);
    summary.hidden = validity.every(Boolean);
    if (!summary.hidden) {
      fields[validity.indexOf(false)].focus();
      return;
    }
    clear();
    window.location.assign('success.html');
  });
  for (const field of fields) field.addEventListener('input', () => {
    if (submitted) {
      validate(field);
      summary.hidden = fields.every(input => !messageFor(input));
    }
    exampleStatus.textContent = '';
    exampleNotice.hidden = true;
    exampleButton.hidden = false;
  });
  exampleButton.addEventListener('click', () => {
    form.elements.display_name.value = 'Анна';
    form.elements.email.value = 'anna@example.test';
    form.elements.message.value = 'Хотим обсудить дом для семьи: много естественного света, дерево и связь с садом.';
    fields.forEach(validate);
    summary.hidden = true;
    exampleNotice.hidden = false;
    exampleButton.hidden = true;
    exampleStatus.textContent = 'Пример заполнен вымышленными данными. Можно проверить заявку.';
    form.elements.display_name.focus();
  });
  // Browsers may keep a page in the back-forward cache: clear transient values on exit and restore.
  window.addEventListener('pagehide', clear);
  window.addEventListener('pageshow', event => { if (event.persisted) clear(); });
  form.querySelector('fieldset').disabled = false;
  document.querySelector('#form-unavailable').hidden = true;
}
