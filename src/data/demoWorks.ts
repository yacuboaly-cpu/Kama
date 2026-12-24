import { Category, Chapter, ChapterComment, UserProfile, Work } from '../types/platform';

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat_acao', name: 'Ação', slug: 'acao', description: 'Combates intensos, lutas e adrenalina.', order: 1 },
  { id: 'cat_fantasia', name: 'Fantasia', slug: 'fantasia', description: 'Mundos arcanos, reinos e magia.', order: 2 },
  { id: 'cat_ficcao', name: 'Ficção Científica', slug: 'ficcao-cientifica', description: 'Futurismo, ciberespaço e distopias.', order: 3 },
  { id: 'cat_romance', name: 'Romance', slug: 'romance', description: 'Laços emocionais e dramas afetivos.', order: 4 },
  { id: 'cat_artes_marciais', name: 'Artes Marciais', slug: 'artes-marciais', description: 'Cultivo espiritual, murim e xianxia.', order: 5 },
  { id: 'cat_drama', name: 'Drama', slug: 'drama', description: 'Narrativas humanas profundas e conflitos.', order: 6 },
  { id: 'cat_misterio', name: 'Mistério', slug: 'misterio', description: 'Investigações, enigmas e suspense.', order: 7 },
  { id: 'cat_slice', name: 'Slice of Life', slug: 'slice-of-life', description: 'Cotidiano reflexivo e ofícios.', order: 8 },
];

export const DEMO_AUTHORS: Record<string, UserProfile> = {
  demo_author_kael: {
    uid: 'demo_author_kael',
    username: 'Estúdio Corvo Negro',
    bio: 'Coletivo independente focado em dark fantasy e manhwas de ação atmosférica.',
    avatarUrl: '/src/assets/images/cover_eclipse_ferro_1797483038427.jpg',
    authorBannerUrl: '/src/assets/images/hero_featured_banner_1797483039486.jpg',
    socialLink: 'https://koma.ink/corvo-negro',
    role: 'author',
    suspended: false,
  },
  demo_author_lin: {
    uid: 'demo_author_lin',
    username: 'Lin Wei Atelier',
    bio: 'Ilustrador e roteirista de xianxia e manhuas clássicos em nanquim digital.',
    avatarUrl: '/src/assets/images/cover_cronicas_jade_1797483042220.jpg',
    authorBannerUrl: '/src/assets/images/cover_cronicas_jade_1797483042220.jpg',
    socialLink: 'https://koma.ink/lin-wei',
    role: 'author',
    suspended: false,
  },
  demo_author_nora: {
    uid: 'demo_author_nora',
    username: 'Nora Viana',
    bio: 'Criadora de webtoons sci-fi sobre cidades noturnas, música e mensageiros urbanos.',
    avatarUrl: '/src/assets/images/cover_frequencia_zero_1797483039173.jpg',
    authorBannerUrl: '/src/assets/images/cover_frequencia_zero_1797483039173.jpg',
    socialLink: 'https://koma.ink/nora-viana',
    role: 'author',
    suspended: false,
  },
  demo_author_kenji: {
    uid: 'demo_author_kenji',
    username: 'Kenji Takahashi',
    bio: 'Mangaká independente dedicado a histórias introspectivas e hachuras em tinta.',
    avatarUrl: '/src/assets/images/cover_atelier_cinzas_1797483040116.jpg',
    authorBannerUrl: '/src/assets/images/cover_atelier_cinzas_1797483040116.jpg',
    socialLink: 'https://koma.ink/kenji',
    role: 'author',
    suspended: false,
  },
  demo_author_clara: {
    uid: 'demo_author_clara',
    username: 'Clara & Solis',
    bio: 'Dupla autoral de fantasia romântica e arquitetura celestial.',
    avatarUrl: '/src/assets/images/cover_jardim_estrelas_1797483039644.jpg',
    authorBannerUrl: '/src/assets/images/cover_jardim_estrelas_1797483039644.jpg',
    socialLink: 'https://koma.ink/clara-solis',
    role: 'author',
    suspended: false,
  },
};

export const DEMO_WORKS: Work[] = [
  {
    id: 'demo_eclipse_ferro',
    title: 'Eclipse de Ferro',
    authorId: 'demo_author_kael',
    authorName: 'Estúdio Corvo Negro',
    synopsis:
      'Após a queda da sétima cidadela, Rael herda uma lâmina fraturada capaz de absorver memórias de guerreiros caídos. Para impedir que o eclipse eterno consuma o continente de Vaelor, ele precisa enfrentar os próprios antigos guardiões da ordem.',
    coverUrl: '/src/assets/images/cover_eclipse_ferro_1797483038427.jpg',
    bannerUrl: '/src/assets/images/hero_featured_banner_1797483039486.jpg',
    format: 'manhwa',
    genres: ['Ação', 'Fantasia', 'Drama'],
    ageRating: '+14',
    publicationStatus: 'ongoing',
    moderationStatus: 'approved',
    featured: true,
    chaptersCount: 3,
    viewsCount: 148200,
    favoritesCount: 19400,
    ratingSum: 2430,
    ratingCount: 500,
    ratingAvg: 4.9,
    monetizationTier: 'freemium',
    coinPricePerChapter: 0,
    createdAt: '2026-11-10T12:00:00Z',
    updatedAt: '2026-12-16T18:30:00Z',
    isDemo: true,
  },
  {
    id: 'demo_frequencia_zero',
    title: 'Frequência Zero',
    authorId: 'demo_author_nora',
    authorName: 'Nora Viana',
    synopsis:
      'Em Neo-Lisboa 2094, entregas físicas de dados criptografados são feitas por mensageiros que navegam pelos trilhos suspensos sob chuva ácida. Quando Kira intercepta uma transmissão que carrega a voz de seu irmão desaparecido, toda a rede corporativa passa a caçá-la.',
    coverUrl: '/src/assets/images/cover_frequencia_zero_1797483039173.jpg',
    bannerUrl: '/src/assets/images/hero_featured_banner_1797483039486.jpg',
    format: 'webtoon',
    genres: ['Ficção Científica', 'Ação', 'Mistério'],
    ageRating: '+14',
    publicationStatus: 'ongoing',
    moderationStatus: 'approved',
    featured: true,
    chaptersCount: 3,
    viewsCount: 96400,
    favoritesCount: 14200,
    ratingSum: 1840,
    ratingCount: 400,
    ratingAvg: 4.8,
    monetizationTier: 'free',
    coinPricePerChapter: 0,
    createdAt: '2026-11-22T15:00:00Z',
    updatedAt: '2026-12-15T20:10:00Z',
    isDemo: true,
  },
  {
    id: 'demo_cronicas_jade',
    title: 'Crônicas da Névoa de Jade',
    authorId: 'demo_author_lin',
    authorName: 'Lin Wei Atelier',
    synopsis:
      'Banido do Pavilhão das Nove Nuvens por recusar técnicas proibidas, Shen Yan passa dez anos meditando na cordilheira silenciosa. Agora, com os portões celestiais prestes a se abrir, um antigo pergaminho reacende a disputa entre as seitas marciais.',
    coverUrl: '/src/assets/images/cover_cronicas_jade_1797483042220.jpg',
    format: 'manhua',
    genres: ['Artes Marciais', 'Fantasia', 'Ação'],
    ageRating: '+12',
    publicationStatus: 'ongoing',
    moderationStatus: 'approved',
    featured: false,
    chaptersCount: 3,
    viewsCount: 84150,
    favoritesCount: 11300,
    ratingSum: 1380,
    ratingCount: 300,
    ratingAvg: 4.6,
    monetizationTier: 'free',
    coinPricePerChapter: 0,
    createdAt: '2026-10-18T09:00:00Z',
    updatedAt: '2026-12-14T14:00:00Z',
    isDemo: true,
  },
  {
    id: 'demo_atelier_cinzas',
    title: 'Atelier das Cinzas',
    authorId: 'demo_author_kenji',
    authorName: 'Kenji Takahashi',
    synopsis:
      'Em uma cidade portuária coberta por neblina perpétua, o relojoeiro Hideo conserta mecanismos que guardam o último segundo de vida de quem os encomenda. Cada cliente traz consigo uma confissão que altera o ritmo do próprio tempo.',
    coverUrl: '/src/assets/images/cover_atelier_cinzas_1797483040116.jpg',
    format: 'manga',
    genres: ['Drama', 'Mistério', 'Slice of Life'],
    ageRating: '+16',
    publicationStatus: 'completed',
    moderationStatus: 'approved',
    featured: false,
    chaptersCount: 3,
    viewsCount: 62900,
    favoritesCount: 9850,
    ratingSum: 1470,
    ratingCount: 300,
    ratingAvg: 4.9,
    monetizationTier: 'free',
    coinPricePerChapter: 0,
    createdAt: '2026-09-05T11:00:00Z',
    updatedAt: '2026-12-10T10:00:00Z',
    isDemo: true,
  },
  {
    id: 'demo_jardim_estrelas',
    title: 'O Jardim das Estrelas Noturnas',
    authorId: 'demo_author_clara',
    authorName: 'Clara & Solis',
    synopsis:
      'Sob a cúpula de vidro do Observatório Real, apenas flores cultivadas à luz das constelações sobrevivem ao inverno secular. A botânica Celeste e o cartógrafo exilado Julian firmam um pacto silencioso para salvar o último broto lunar.',
    coverUrl: '/src/assets/images/cover_jardim_estrelas_1797483039644.jpg',
    format: 'webtoon',
    genres: ['Romance', 'Fantasia', 'Drama'],
    ageRating: 'Livre',
    publicationStatus: 'ongoing',
    moderationStatus: 'approved',
    featured: true,
    chaptersCount: 3,
    viewsCount: 112500,
    favoritesCount: 16900,
    ratingSum: 1920,
    ratingCount: 400,
    ratingAvg: 4.8,
    monetizationTier: 'free',
    coinPricePerChapter: 0,
    createdAt: '2026-11-28T16:00:00Z',
    updatedAt: '2026-12-16T09:15:00Z',
    isDemo: true,
  },
  {
    id: 'demo_lamina_horizonte',
    title: 'Lâmina do Horizonte',
    authorId: 'demo_author_kenji',
    authorName: 'Kenji Takahashi',
    synopsis:
      'Uma expedição cartográfica atravessa o mar de sal branco onde nenhuma bússola aponta para o norte. Entre tempestades magnéticas e ruínas submersas, a espadachim Sora descobre que o mapa foi desenhado de trás para frente.',
    coverUrl: '',
    format: 'manga',
    genres: ['Ação', 'Drama', 'Mistério'],
    ageRating: '+14',
    publicationStatus: 'hiatus',
    moderationStatus: 'approved',
    featured: false,
    chaptersCount: 2,
    viewsCount: 41200,
    favoritesCount: 5400,
    ratingSum: 690,
    ratingCount: 150,
    ratingAvg: 4.6,
    monetizationTier: 'free',
    coinPricePerChapter: 0,
    createdAt: '2026-12-01T08:00:00Z',
    updatedAt: '2026-12-12T17:45:00Z',
    isDemo: true,
  },
];

export interface ComicSceneBlueprint {
  title: string;
  subtitle: string;
  palette: [string, string, string];
  panels: {
    caption?: string;
    dialogue?: string;
    speaker?: string;
    sfx?: string;
    mood: 'action' | 'dialogue' | 'establishing' | 'climax';
  }[];
}

export const DEMO_COMIC_SCENES: Record<string, ComicSceneBlueprint> = {
  'comic://demo_eclipse_ferro/1/1': {
    title: 'Capítulo 1 · A Cidadela Partida',
    subtitle: 'Cena 01 — Muralha Norte de Vaelor',
    palette: ['#0f172a', '#991b1b', '#f43f5e'],
    panels: [
      {
        mood: 'establishing',
        caption: 'Há sete anos o céu não conhece o meio-dia.',
        sfx: 'RAAAASHHH—',
      },
      {
        mood: 'dialogue',
        speaker: 'RAEL',
        dialogue: 'Se a guarda caiu antes do amanhecer, só resta descer até a forja.',
      },
      {
        mood: 'action',
        sfx: 'CLANG!!',
        caption: 'A lâmina fraturada respondeu ao chamado das cinzas.',
      },
    ],
  },
  'comic://demo_eclipse_ferro/1/2': {
    title: 'Capítulo 1 · A Cidadela Partida',
    subtitle: 'Cena 02 — Ecos do Pacto',
    palette: ['#111827', '#7f1d1d', '#fb7185'],
    panels: [
      {
        mood: 'dialogue',
        speaker: 'VOZ NA LÂMINA',
        dialogue: 'Cada corte tem um peso. Você lembra o nome de quem empunhou este aço antes?',
      },
      {
        mood: 'climax',
        speaker: 'RAEL',
        dialogue: 'Eu não preciso lembrar. Só preciso que o ferro não quebre hoje.',
        sfx: 'VUUUUM!',
      },
    ],
  },
  'comic://demo_eclipse_ferro/1/3': {
    title: 'Capítulo 1 · A Cidadela Partida',
    subtitle: 'Cena 03 — O Primeiro Selo',
    palette: ['#09090b', '#be123c', '#fda4af'],
    panels: [
      {
        mood: 'action',
        sfx: 'KRAAAK!',
        caption: 'O monólito negro rachou ao meio sob o impacto.',
      },
      {
        mood: 'establishing',
        caption: 'Continua no próximo capítulo: Juramento de Cinzas.',
      },
    ],
  },
};

export function getDemoChaptersForWork(work: Work): Chapter[] {
  const mode = work.format === 'manga' ? 'horizontal' : 'vertical';
  const count = work.chaptersCount || 3;
  const titles = [
    'O Primeiro Sinal',
    'Sombras na Fronteira',
    'Ponto de Ruptura',
    'Limiar Silencioso',
  ];

  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    const chId = `${work.id}_ch_${num}`;
    const pagesCount = 4;
    const pageUrls = Array.from({ length: pagesCount }, (_p, pIdx) => {
      return `comic://${work.id}/${num}/${pIdx + 1}`;
    });
    return {
      id: chId,
      workId: work.id,
      authorId: work.authorId,
      number: num,
      title: titles[idx] || `Capítulo ${num}`,
      readingMode: mode,
      contentType: 'images',
      pageCount: pagesCount,
      pageUrls,
      viewsCount: Math.round(work.viewsCount / count) - idx * 800,
      isLocked: false,
      coinCost: 0,
      publishedAt: work.updatedAt,
      updatedAt: work.updatedAt,
      isDemo: true,
    };
  });
}

export const INITIAL_DEMO_COMMENTS: ChapterComment[] = [
  {
    id: 'demo_cmt_1',
    workId: 'demo_eclipse_ferro',
    chapterId: 'demo_eclipse_ferro_ch_1',
    userId: 'demo_reader_1',
    username: 'Mateus_K',
    content: 'A atmosfera sombria desse primeiro capítulo ficou absurda. A transição de quadros no modo vertical funciona muito bem no celular.',
    parentCommentId: '',
    likesCount: 24,
    hidden: false,
    createdAt: '2026-12-15T19:00:00Z',
    updatedAt: '2026-12-15T19:00:00Z',
  },
  {
    id: 'demo_cmt_2',
    workId: 'demo_eclipse_ferro',
    chapterId: 'demo_eclipse_ferro_ch_1',
    userId: 'demo_reader_2',
    username: 'Helena_Art',
    content: 'Concordo! O contraste entre o carmesim das runas e a pedra escura dá uma identidade visual imediata.',
    parentCommentId: 'demo_cmt_1',
    likesCount: 9,
    hidden: false,
    createdAt: '2026-12-15T20:15:00Z',
    updatedAt: '2026-12-15T20:15:00Z',
  },
];
