// Convenience cache stored STRICTLY in the user's own browser localStorage.
// Never sent to or saved on the user's account in the database.

const KEY = 'curfew_local_ticket_prefill_v1';

export function loadLocalContact() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : { name: '', block: 'B1', phone: '' };
  } catch {
    return { name: '', block: 'B1', phone: '' };
  }
}

export function saveLocalContact(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify({
      name: data.name || '',
      block: data.block || 'B1',
      phone: data.phone || '',
    }));
  } catch {
    // ignore storage quota issues
  }
}

export function clearLocalContact() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
