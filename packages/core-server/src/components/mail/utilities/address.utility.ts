/** Helpers for mailbox address strings. */
export class MailAddressUtility {
  /**
   * Splits one or more RFC 5322 mailbox strings into individual addresses. A caller-supplied `to`
   * is frequently a single comma-separated string (`"a@x.com, b@y.com"`), not an array - treating
   * it as one opaque address turns it into a single malformed recipient. Splitting only at
   * top-level commas (outside a quoted display name) keeps `"Doe, Jane" <jane@x.com>` intact while
   * still separating `"Doe, Jane" <jane@x.com>, bob@y.com` into its two mailboxes.
   */
  static splitList(opts: { value: string | string[] }): string[] {
    const { value } = opts;
    const items = Array.isArray(value) ? value : [value];
    const addresses: string[] = [];

    for (const item of items) {
      let current = '';
      let inQuotes = false;

      for (const char of item) {
        if (char === '"') {
          inQuotes = !inQuotes;
        }

        if (char === ',' && !inQuotes) {
          MailAddressUtility.pushTrimmed({ addresses, value: current });
          current = '';
          continue;
        }

        current += char;
      }

      MailAddressUtility.pushTrimmed({ addresses, value: current });
    }

    return addresses;
  }

  private static pushTrimmed(opts: { addresses: string[]; value: string }): void {
    const { addresses, value } = opts;
    const trimmed = value.trim();

    if (trimmed) {
      addresses.push(trimmed);
    }
  }
}
