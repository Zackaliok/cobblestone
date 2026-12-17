/**
 * Raccourci de la page d'accueil (#73) : Ctrl+Maj+H, ou Cmd+Maj+H sous macOS.
 *
 * Avec Maj enfoncée, `key` vaut `H` : on compare sans tenir compte de la casse.
 * Alt est exclu pour ne pas capturer une combinaison AltGr (Ctrl+Alt sous
 * Windows) qui produirait un autre caractère.
 */
export function isHomeShortcut(event: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
}): boolean {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || !event.shiftKey) return false;
  return event.key.toLowerCase() === 'h';
}

/** Libellé du raccourci, pour les infobulles. */
export function homeShortcutLabel(
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
): string {
  return /Mac/i.test(userAgent) ? '⌘⇧H' : 'Ctrl+Maj+H';
}
