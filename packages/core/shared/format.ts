export function rupees(paise: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: paise % 100 === 0 ? 0 : 2 }).format(paise / 100);
}

/** Indian mobile number as `91XXXXXXXXXX`, or null when it is not one. */
export function normalisePhone(input: string): string | null {
  const digits = input.replace(/\D/g, "").replace(/^0+/, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `91${local}` : null;
}

export function displayPhone(phone: string): string {
  return phone.length === 12 ? `${phone.slice(2, 7)} ${phone.slice(7)}` : phone;
}

/** Opens WhatsApp with a ready message. The person still has to press Send. */
export function whatsappLink(phone: string | null, message: string): string {
  return `https://wa.me/${phone ?? ""}?text=${encodeURIComponent(message)}`;
}
