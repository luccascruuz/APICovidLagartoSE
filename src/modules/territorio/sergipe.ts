export interface Municipio {
  codigoIbge: string
  codigoIbge7: string
  nome: string
  slug: string
}

export const UF = { sigla: 'SE', nome: 'Sergipe', codigoIbge: '28' } as const

export const MUNICIPIOS: readonly Municipio[] = [
  { codigoIbge: '280010', codigoIbge7: '2800100', nome: 'Amparo do São Francisco', slug: 'amparo-do-sao-francisco' },
  { codigoIbge: '280020', codigoIbge7: '2800209', nome: 'Aquidabã', slug: 'aquidaba' },
  { codigoIbge: '280030', codigoIbge7: '2800308', nome: 'Aracaju', slug: 'aracaju' },
  { codigoIbge: '280040', codigoIbge7: '2800407', nome: 'Arauá', slug: 'araua' },
  { codigoIbge: '280050', codigoIbge7: '2800506', nome: 'Areia Branca', slug: 'areia-branca' },
  { codigoIbge: '280060', codigoIbge7: '2800605', nome: 'Barra dos Coqueiros', slug: 'barra-dos-coqueiros' },
  { codigoIbge: '280067', codigoIbge7: '2800670', nome: 'Boquim', slug: 'boquim' },
  { codigoIbge: '280070', codigoIbge7: '2800704', nome: 'Brejo Grande', slug: 'brejo-grande' },
  { codigoIbge: '280100', codigoIbge7: '2801009', nome: 'Campo do Brito', slug: 'campo-do-brito' },
  { codigoIbge: '280110', codigoIbge7: '2801108', nome: 'Canhoba', slug: 'canhoba' },
  { codigoIbge: '280120', codigoIbge7: '2801207', nome: 'Canindé de São Francisco', slug: 'caninde-de-sao-francisco' },
  { codigoIbge: '280130', codigoIbge7: '2801306', nome: 'Capela', slug: 'capela' },
  { codigoIbge: '280140', codigoIbge7: '2801405', nome: 'Carira', slug: 'carira' },
  { codigoIbge: '280150', codigoIbge7: '2801504', nome: 'Carmópolis', slug: 'carmopolis' },
  { codigoIbge: '280160', codigoIbge7: '2801603', nome: 'Cedro de São João', slug: 'cedro-de-sao-joao' },
  { codigoIbge: '280170', codigoIbge7: '2801702', nome: 'Cristinápolis', slug: 'cristinapolis' },
  { codigoIbge: '280190', codigoIbge7: '2801900', nome: 'Cumbe', slug: 'cumbe' },
  { codigoIbge: '280200', codigoIbge7: '2802007', nome: 'Divina Pastora', slug: 'divina-pastora' },
  { codigoIbge: '280210', codigoIbge7: '2802106', nome: 'Estância', slug: 'estancia' },
  { codigoIbge: '280220', codigoIbge7: '2802205', nome: 'Feira Nova', slug: 'feira-nova' },
  { codigoIbge: '280230', codigoIbge7: '2802304', nome: 'Frei Paulo', slug: 'frei-paulo' },
  { codigoIbge: '280240', codigoIbge7: '2802403', nome: 'Gararu', slug: 'gararu' },
  { codigoIbge: '280250', codigoIbge7: '2802502', nome: 'General Maynard', slug: 'general-maynard' },
  { codigoIbge: '280260', codigoIbge7: '2802601', nome: 'Graccho Cardoso', slug: 'graccho-cardoso' },
  { codigoIbge: '280270', codigoIbge7: '2802700', nome: 'Ilha das Flores', slug: 'ilha-das-flores' },
  { codigoIbge: '280280', codigoIbge7: '2802809', nome: 'Indiaroba', slug: 'indiaroba' },
  { codigoIbge: '280290', codigoIbge7: '2802908', nome: 'Itabaiana', slug: 'itabaiana' },
  { codigoIbge: '280300', codigoIbge7: '2803005', nome: 'Itabaianinha', slug: 'itabaianinha' },
  { codigoIbge: '280310', codigoIbge7: '2803104', nome: 'Itabi', slug: 'itabi' },
  { codigoIbge: '280320', codigoIbge7: '2803203', nome: 'Itaporanga d\'Ajuda', slug: 'itaporanga-d-ajuda' },
  { codigoIbge: '280330', codigoIbge7: '2803302', nome: 'Japaratuba', slug: 'japaratuba' },
  { codigoIbge: '280340', codigoIbge7: '2803401', nome: 'Japoatã', slug: 'japoata' },
  { codigoIbge: '280350', codigoIbge7: '2803500', nome: 'Lagarto', slug: 'lagarto' },
  { codigoIbge: '280360', codigoIbge7: '2803609', nome: 'Laranjeiras', slug: 'laranjeiras' },
  { codigoIbge: '280370', codigoIbge7: '2803708', nome: 'Macambira', slug: 'macambira' },
  { codigoIbge: '280380', codigoIbge7: '2803807', nome: 'Malhada dos Bois', slug: 'malhada-dos-bois' },
  { codigoIbge: '280390', codigoIbge7: '2803906', nome: 'Malhador', slug: 'malhador' },
  { codigoIbge: '280400', codigoIbge7: '2804003', nome: 'Maruim', slug: 'maruim' },
  { codigoIbge: '280410', codigoIbge7: '2804102', nome: 'Moita Bonita', slug: 'moita-bonita' },
  { codigoIbge: '280420', codigoIbge7: '2804201', nome: 'Monte Alegre de Sergipe', slug: 'monte-alegre-de-sergipe' },
  { codigoIbge: '280430', codigoIbge7: '2804300', nome: 'Muribeca', slug: 'muribeca' },
  { codigoIbge: '280440', codigoIbge7: '2804409', nome: 'Neópolis', slug: 'neopolis' },
  { codigoIbge: '280445', codigoIbge7: '2804458', nome: 'Nossa Senhora Aparecida', slug: 'nossa-senhora-aparecida' },
  { codigoIbge: '280450', codigoIbge7: '2804508', nome: 'Nossa Senhora da Glória', slug: 'nossa-senhora-da-gloria' },
  { codigoIbge: '280460', codigoIbge7: '2804607', nome: 'Nossa Senhora das Dores', slug: 'nossa-senhora-das-dores' },
  { codigoIbge: '280470', codigoIbge7: '2804706', nome: 'Nossa Senhora de Lourdes', slug: 'nossa-senhora-de-lourdes' },
  { codigoIbge: '280480', codigoIbge7: '2804805', nome: 'Nossa Senhora do Socorro', slug: 'nossa-senhora-do-socorro' },
  { codigoIbge: '280490', codigoIbge7: '2804904', nome: 'Pacatuba', slug: 'pacatuba' },
  { codigoIbge: '280500', codigoIbge7: '2805000', nome: 'Pedra Mole', slug: 'pedra-mole' },
  { codigoIbge: '280510', codigoIbge7: '2805109', nome: 'Pedrinhas', slug: 'pedrinhas' },
  { codigoIbge: '280520', codigoIbge7: '2805208', nome: 'Pinhão', slug: 'pinhao' },
  { codigoIbge: '280530', codigoIbge7: '2805307', nome: 'Pirambu', slug: 'pirambu' },
  { codigoIbge: '280540', codigoIbge7: '2805406', nome: 'Poço Redondo', slug: 'poco-redondo' },
  { codigoIbge: '280550', codigoIbge7: '2805505', nome: 'Poço Verde', slug: 'poco-verde' },
  { codigoIbge: '280560', codigoIbge7: '2805604', nome: 'Porto da Folha', slug: 'porto-da-folha' },
  { codigoIbge: '280570', codigoIbge7: '2805703', nome: 'Propriá', slug: 'propria' },
  { codigoIbge: '280580', codigoIbge7: '2805802', nome: 'Riachão do Dantas', slug: 'riachao-do-dantas' },
  { codigoIbge: '280590', codigoIbge7: '2805901', nome: 'Riachuelo', slug: 'riachuelo' },
  { codigoIbge: '280600', codigoIbge7: '2806008', nome: 'Ribeirópolis', slug: 'ribeiropolis' },
  { codigoIbge: '280610', codigoIbge7: '2806107', nome: 'Rosário do Catete', slug: 'rosario-do-catete' },
  { codigoIbge: '280620', codigoIbge7: '2806206', nome: 'Salgado', slug: 'salgado' },
  { codigoIbge: '280630', codigoIbge7: '2806305', nome: 'Santa Luzia do Itanhy', slug: 'santa-luzia-do-itanhy' },
  { codigoIbge: '280650', codigoIbge7: '2806503', nome: 'Santa Rosa de Lima', slug: 'santa-rosa-de-lima' },
  { codigoIbge: '280640', codigoIbge7: '2806404', nome: 'Santana do São Francisco', slug: 'santana-do-sao-francisco' },
  { codigoIbge: '280660', codigoIbge7: '2806602', nome: 'Santo Amaro das Brotas', slug: 'santo-amaro-das-brotas' },
  { codigoIbge: '280670', codigoIbge7: '2806701', nome: 'São Cristóvão', slug: 'sao-cristovao' },
  { codigoIbge: '280680', codigoIbge7: '2806800', nome: 'São Domingos', slug: 'sao-domingos' },
  { codigoIbge: '280690', codigoIbge7: '2806909', nome: 'São Francisco', slug: 'sao-francisco' },
  { codigoIbge: '280700', codigoIbge7: '2807006', nome: 'São Miguel do Aleixo', slug: 'sao-miguel-do-aleixo' },
  { codigoIbge: '280710', codigoIbge7: '2807105', nome: 'Simão Dias', slug: 'simao-dias' },
  { codigoIbge: '280720', codigoIbge7: '2807204', nome: 'Siriri', slug: 'siriri' },
  { codigoIbge: '280730', codigoIbge7: '2807303', nome: 'Telha', slug: 'telha' },
  { codigoIbge: '280740', codigoIbge7: '2807402', nome: 'Tobias Barreto', slug: 'tobias-barreto' },
  { codigoIbge: '280750', codigoIbge7: '2807501', nome: 'Tomar do Geru', slug: 'tomar-do-geru' },
  { codigoIbge: '280760', codigoIbge7: '2807600', nome: 'Umbaúba', slug: 'umbauba' },
]

const porChave = new Map<string, Municipio>()
for (const municipio of MUNICIPIOS) {
  porChave.set(municipio.codigoIbge, municipio)
  porChave.set(municipio.codigoIbge7, municipio)
  porChave.set(municipio.slug, municipio)
}

export function normalizarNome(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

export function buscarMunicipio(chave: string): Municipio | undefined {
  const valor = chave.trim()
  return porChave.get(valor) ?? porChave.get(normalizarNome(valor))
}

export function pertenceAUf(codigoIbge: string): boolean {
  return codigoIbge.startsWith(UF.codigoIbge)
}
