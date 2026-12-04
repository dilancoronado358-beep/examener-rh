/**
 * Normaliza un número telefónico de Ecuador para WhatsApp (formato internacional sin '+' ni '0' inicial: 5939XXXXXXXX).
 * Ejemplos:
 *  - "0969930639"        -> "593969930639"
 *  - "096 993 0639"      -> "593969930639"
 *  - "969930639"         -> "593969930639"
 *  - "+593 096 993 0639" -> "593969930639"
 *  - "+593 969930639"    -> "593969930639"
 *  - "5930969930639"     -> "593969930639"
 *  - "00593969930639"    -> "593969930639"
 */
export function normalizeEcuadorPhoneForWhatsApp(rawPhone: string): string {
  let digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';

  // Quitar prefijo internacional 00 si existe (ej: 00593...)
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Si ya empieza con 593, corregir si pusieron 0 después del 593 (ej: 593096...)
  if (digits.startsWith('593')) {
    const rest = digits.slice(3).replace(/^0+/, '');
    return `593${rest}`;
  }

  // Quitar el/los ceros iniciales locales de Ecuador (ej: 0969930639 -> 969930639)
  const localWithoutZero = digits.replace(/^0+/, '');
  return `593${localWithoutZero}`;
}

/**
 * Formatea un número de Ecuador para mostrar o almacenar de forma limpia (+593 9XXXXXXXX).
 */
export function formatEcuadorPhoneDisplay(rawPhone: string): string {
  const wa = normalizeEcuadorPhoneForWhatsApp(rawPhone);
  if (!wa) return '';
  return `+${wa.slice(0, 3)} ${wa.slice(3)}`;
}

/**
 * Construye el enlace oficial de WhatsApp (https://wa.me/593...) asegurando que nunca abra un @usuario.
 */
export function buildEcuadorWhatsAppUrl(rawPhone: string, message: string): string {
  const waNumber = normalizeEcuadorPhoneForWhatsApp(rawPhone);
  const encodedText = encodeURIComponent(message);
  if (!waNumber) {
    return `https://wa.me/?text=${encodedText}`;
  }
  return `https://wa.me/${waNumber}?text=${encodedText}`;
}
