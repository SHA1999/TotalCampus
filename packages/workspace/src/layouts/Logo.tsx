// The same drawing as campus-weave.svg, which is the browser tab's icon. It is part of the page, because
// every app would load the file from an address of its own and the logo would blink on the way.
export const brand =
  '<svg viewBox="0 -56 290 290" width="40" height="40" aria-hidden="true">' +
  '<path fill="#174bff" d="M40 0c49 3 89 19 105 65C118 40 85 29 40 25ZM4 31h29q24 0 32 22l17 46q3 10 11 2l21-22q17-18 39-6l23 12q-10-1-18 7l-76 76q-17 16-26-6L1 36q-2-5 3-5Z"/>' +
  '<path fill="#00bca6" d="M251 0c-49 3-89 19-106 65 28-25 61-36 106-40Zm35 31h-31q-24 0-32 23l-17 45q-3 10-11 2l-5-5-41 41 31 31q10 10 23 10h24q13 0 18-15l44-127q2-5-3-5Z"/>' +
  '</svg>CampusWeave'

export function Logo() {
  return <div className="brand" dangerouslySetInnerHTML={{ __html: brand }} />
}
