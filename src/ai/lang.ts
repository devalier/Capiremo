// Tiny English/Italian guess for choosing a speaking voice. Good enough for short family messages.
const IT = new Set(
  'il lo la le gli un una di da in con su per che non è e sono sei ho hai ha abbiamo come stai ciao grazie oggi domani dove quando perché anche molto bene sì mi ti ci si vieni andiamo papà mamma casa sera mangiato fatto questo quella'.split(
    ' ',
  ),
);
const EN = new Set(
  'the a an of to in on for is are was were i you he she we they it and not do does did have has had what when where how why this that today tomorrow thanks thank please yes no can will would my your love see'.split(
    ' ',
  ),
);

export function guessLang(text: string): 'it' | 'en' {
  let it = 0;
  let en = 0;
  for (const w of text.toLowerCase().split(/[^\p{L}']+/u)) {
    if (IT.has(w)) it++;
    if (EN.has(w)) en++;
  }
  if (/[àèéìòù]/i.test(text)) it += 1;
  return it > en ? 'it' : 'en';
}
