export type LinkStatus = 'active' | 'capped' | 'disabled';

export interface Link {
  id: number;
  slug: string;
  destinationUrl: string;
  maxClicks: number | null;
  clicks: number;
  enabled: boolean;
  createdAt: string;
  status: LinkStatus;
}

export interface ListResult {
  items: Link[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DayBucket {
  date: string; // YYYY-MM-DD
  count: number;
}

export interface LinkDetail {
  link: Link;
  clicksPerDay: DayBucket[];
}