export class CursorPageResponse<T> {
  total?: number;

  constructor(
    public data: T[],
    public nextCursor: string | null,
    public hasNextPage: boolean
  ) {}
}
