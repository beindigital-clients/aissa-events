/**
 * Espaces insécables dans les montants (« 4 500 € ») : sans cela, un prix saisi dans Sanity
 * avec des espaces simples se coupe entre les chiffres, ou avant le signe €, sur les écrans
 * étroits. L'espace entre un mot et le montant reste normale, pour que la ligne puisse s'y couper.
 */
export function keepAmountTogether(text: string): string {
  return text.replace(/(?<=\d) (?=\d)/g, "\u00a0").replace(/ €/g, "\u00a0€");
}
