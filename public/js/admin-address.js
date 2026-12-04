// The "How should Butler address you?" choice, on the setup screen and under Dashboard → General.
import { ADDRESSES, cleanAddress } from './address.js';

const LABELS = { '': 'No title', sir: 'Sir', madam: 'Madam', 'my lord': 'My lord', 'my lady': 'My lady', master: 'Master', other: 'Something else' };

/** Builds the choice into `box`; returns { get, set }. */
export function addressPicker(box, name) {
  const field = document.createElement('fieldset');
  field.className = 'address-pick';
  const legend = document.createElement('legend');
  legend.textContent = 'How should Butler address you?';
  const row = document.createElement('div');
  row.className = 'address-options';
  for (const value of ['', ...ADDRESSES, 'other']) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = name;
    radio.value = value;
    const span = document.createElement('span');
    span.textContent = LABELS[value];
    label.append(radio, span);
    row.append(label);
  }
  const other = document.createElement('input');
  other.className = 'input';
  other.maxLength = 40;
  other.placeholder = 'Your own words, such as Master James';
  other.setAttribute('aria-label', 'How Butler should address you');
  other.hidden = true;
  const hint = document.createElement('small');
  hint.className = 'muted';
  hint.textContent = 'Butler uses it in greetings and now and then in answers: “Good evening, sir.”';
  field.append(legend, row, other, hint);
  box.replaceChildren(field);
  const picked = () => row.querySelector('input:checked')?.value ?? '';
  const sync = () => { other.hidden = picked() !== 'other'; if (!other.hidden && document.activeElement?.name === name) other.focus(); };
  row.addEventListener('change', sync);
  return {
    get: () => (picked() === 'other' ? cleanAddress(other.value) : picked()),
    set(value) {
      const v = cleanAddress(value);
      const pick = !v ? '' : ADDRESSES.includes(v) ? v : 'other';
      row.querySelector(`input[value="${pick}"]`).checked = true;
      other.value = pick === 'other' ? v : '';
      other.hidden = pick !== 'other';
    },
  };
}
