// The error the API answers with. `code` is the stable identifier clients switch on; the message is translated
// into the language of the request when the response is written (see app.ts).

import type { Lang, Params } from '../shared/i18n/core.js';
import { serverText, type ServerMsgKey } from './messages.js';

export class HttpError extends Error {
  /**
   * `message` is the text for logs and for callers without a language (English when created with `httpError`).
   * With `key` the response carries the text in the language of the request.
   */
  constructor(public status: number, public code: string, message: string, public key?: ServerMsgKey, public params?: Params) {
    super(message);
  }

  /** The message in `lang`. */
  localized(lang: Lang): string {
    return this.key ? serverText(lang, this.key, this.params) : this.message;
  }
}

/** An HttpError whose message follows the language of the request. */
export function httpError(status: number, code: string, key: ServerMsgKey, params?: Params): HttpError {
  return new HttpError(status, code, serverText('en', key, params), key, params);
}
