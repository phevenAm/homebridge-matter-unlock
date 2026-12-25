'use strict';

const { hasThreadRoute } = require('./network');

/** Accepts what people paste: "1234-567-8901", spaces, or the text inside a QR code ("MT:..."). */
function pairingOptions(input) {
  const text = String(input ?? '').trim();
  if (/^MT:/i.test(text)) {
    return { pairingCode: text.toUpperCase() };
  }
  const digits = text.replace(/[\s-]/g, '');
  if (!/^(\d{11}|\d{21})$/.test(digits)) {
    throw new Error('That code isn\'t the right length. It should be 11 numbers, like 1234-567-8901.');
  }
  return { pairingCode: digits };
}

/** Turns a Matter error into something you can act on. */
function explainPairingError(error) {
  const text = collectMessages(error).join(' | ');

  if (/passcode|checksum|check digit|pairing code/i.test(text)) {
    return 'That code didn\'t work. Get a new code from the Home app and try again.';
  }
  if (/discover|no device|not found|timed? ?out|could be commissioned/i.test(text)) {
    return 'Couldn\'t find the device. Check pairing mode is still on in the Home app, and that the code is new. '
      + `Codes only last a few minutes.${threadHint()}`;
  }
  if (/unreachable|connect|session|no response/i.test(text)) {
    return `Found the device but couldn't finish talking to it. Try again with a new code.${threadHint()}`;
  }
  return `Couldn't add the device: ${error?.message ?? error}`;
}

function threadHint() {
  return hasThreadRoute()
    ? ''
    : ' If this is an IKEA device: your Homebridge computer has no route to your Thread network yet. '
      + 'See "Thread devices can\'t be found" in the README.';
}

function collectMessages(error, found = []) {
  if (!error || found.length > 20) {
    return found;
  }
  found.push(String(error.message ?? error), String(error.constructor?.name ?? ''));
  for (const inner of [error.cause, ...(error.errors ?? [])]) {
    collectMessages(inner, found);
  }
  return found;
}

module.exports = { pairingOptions, explainPairingError };
