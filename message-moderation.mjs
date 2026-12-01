// Whole-word matches keep substrings in ordinary words from triggering the filter.
const slurs = [
  'chink', 'coon', 'dyke', 'fag', 'faggot', 'gook', 'kike', 'nigga', 'nigger',
  'paki', 'retard', 'retarded', 'spic', 'spick', 'tranny', 'trannies', 'wetback',
];

const substitutes = {
  a: '[a4@]', e: '[e3]', g: '[g69]', i: '[i1!|]', o: '[o0]', s: '[s5$]', t: '[t7]',
};
const separator = String.raw`[^\p{L}\p{N}]*`;
const patterns = slurs.map(word => [...word].map(letter => substitutes[letter] || letter).join(separator) + 's?');
const blocked = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${patterns.join('|')})(?![\p{L}\p{N}])`, 'u');

export function containsSlur(message) {
  const normalized = message.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{Cf}]/gu, '');
  return blocked.test(normalized);
}
