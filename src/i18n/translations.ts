export type SupportedLocale = 'pt' | 'en';

export interface TranslationDictionary {
  brandName: string;
  nav: {
    home: string;
    catalog: string;
    authors: string;
    library: string;
    admin: string;
    login: string;
    profile: string;
  };
  home: {
    heroKicker: string;
    readNow: string;
    viewDetails: string;
    searchPlaceholder: string;
    categoriesTitle: string;
    recentReleasesTitle: string;
    popularTitle: string;
    topRatedTitle: string;
    recentUpdatesTitle: string;
    recommendedTitle: string;
    viewAll: string;
  };
  formats: {
    all: string;
    manga: string;
    manhwa: string;
    manhua: string;
    webtoon: string;
  };
  status: {
    ongoing: string;
    completed: string;
    hiatus: string;
  };
  moderation: {
    pending: string;
    approved: string;
    rejected: string;
  };
  reader: {
    verticalMode: string;
    horizontalMode: string;
    brightness: string;
    prevChapter: string;
    nextChapter: string;
    backToWork: string;
    commentsTitle: string;
    postComment: string;
    reply: string;
    fullscreen: string;
    exitFullscreen: string;
    resetZoom: string;
  };
  footer: {
    tagline: string;
    rights: string;
  };
}

export const TRANSLATIONS: Record<SupportedLocale, TranslationDictionary> = {
  pt: {
    brandName: 'Koma',
    nav: {
      home: 'Início',
      catalog: 'Catálogo',
      authors: 'Estúdio',
      library: 'Biblioteca',
      admin: 'Administração',
      login: 'Entrar',
      profile: 'Perfil',
    },
    home: {
      heroKicker: 'Destaque editorial',
      readNow: 'Ler agora',
      viewDetails: 'Ver obra',
      searchPlaceholder: 'Buscar mangás, manhwas, webtoons ou autores...',
      categoriesTitle: 'Explorar por gênero',
      recentReleasesTitle: 'Lançamentos recentes',
      popularTitle: 'Obras populares',
      topRatedTitle: 'Mais bem avaliadas',
      recentUpdatesTitle: 'Atualizações recentes',
      recommendedTitle: 'Recomendado para você',
      viewAll: 'Ver tudo',
    },
    formats: {
      all: 'Todos',
      manga: 'Mangá',
      manhwa: 'Manhwa',
      manhua: 'Manhua',
      webtoon: 'Webtoon',
    },
    status: {
      ongoing: 'Em andamento',
      completed: 'Concluído',
      hiatus: 'Em hiato',
    },
    moderation: {
      pending: 'Em análise',
      approved: 'Aprovado',
      rejected: 'Rejeitado',
    },
    reader: {
      verticalMode: 'Webtoon (Vertical)',
      horizontalMode: 'Mangá (Horizontal)',
      brightness: 'Brilho',
      prevChapter: 'Capítulo anterior',
      nextChapter: 'Próximo capítulo',
      backToWork: 'Voltar para a obra',
      commentsTitle: 'Comentários do capítulo',
      postComment: 'Publicar comentário',
      reply: 'Responder',
      fullscreen: 'Tela cheia',
      exitFullscreen: 'Sair da tela cheia',
      resetZoom: 'Resetar zoom',
    },
    footer: {
      tagline: 'Publicação independente e leitura digital de mangás, manhwas, manhuas e webtoons.',
      rights: 'Koma Plataforma Digital',
    },
  },
  en: {
    brandName: 'Koma',
    nav: {
      home: 'Home',
      catalog: 'Catalog',
      authors: 'Studio',
      library: 'Library',
      admin: 'Admin',
      login: 'Sign in',
      profile: 'Profile',
    },
    home: {
      heroKicker: 'Editorial spotlight',
      readNow: 'Read now',
      viewDetails: 'View series',
      searchPlaceholder: 'Search manga, manhwa, webtoons, or authors...',
      categoriesTitle: 'Browse by genre',
      recentReleasesTitle: 'Recent releases',
      popularTitle: 'Popular series',
      topRatedTitle: 'Top rated',
      recentUpdatesTitle: 'Recent updates',
      recommendedTitle: 'Recommended for you',
      viewAll: 'View all',
    },
    formats: {
      all: 'All',
      manga: 'Manga',
      manhwa: 'Manhwa',
      manhua: 'Manhua',
      webtoon: 'Webtoon',
    },
    status: {
      ongoing: 'Ongoing',
      completed: 'Completed',
      hiatus: 'Hiatus',
    },
    moderation: {
      pending: 'Pending review',
      approved: 'Approved',
      rejected: 'Rejected',
    },
    reader: {
      verticalMode: 'Webtoon (Vertical)',
      horizontalMode: 'Manga (Horizontal)',
      brightness: 'Brightness',
      prevChapter: 'Previous chapter',
      nextChapter: 'Next chapter',
      backToWork: 'Back to series',
      commentsTitle: 'Chapter comments',
      postComment: 'Post comment',
      reply: 'Reply',
      fullscreen: 'Fullscreen',
      exitFullscreen: 'Exit fullscreen',
      resetZoom: 'Reset zoom',
    },
    footer: {
      tagline: 'Independent publishing and digital reading for manga, manhwa, manhua, and webtoons.',
      rights: 'Koma Digital Platform',
    },
  },
};
