export type OpdsLink = {
  rel: string;
  href: string;
  type?: string;
  title?: string;
};

export type OpdsDownloadLink = {
  href: string;
  type?: string;
};

export type OpdsEntry = {
  id: string;
  title: string;
  authors: string[];
  summary?: string;
  coverUrl?: string;
  thumbnailUrl?: string;
  downloads: OpdsDownloadLink[];
  /** Feed to open when the user taps this entry, when it is a navigation entry. */
  navigationUrl?: string;
  links: OpdsLink[];
  updated?: string;
  published?: string;
};

export type OpdsFeed = {
  title?: string;
  links: OpdsLink[];
  entries: OpdsEntry[];
  nextUrl?: string;
  searchUrl?: string;
};

export type OpdsSettings = {
  /** Full OPDS URL. For Kavita it already includes the API key. */
  serverUrl: string;
  username?: string;
  password?: string;
};

export type OpdsDownloadedFile = {
  uri: string;
  filename: string;
  mime: string;
};
