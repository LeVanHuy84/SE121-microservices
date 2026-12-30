import {
  EPOCH,
  SnowflakeGenerator,
  snowflakeId,
  TIMESTAMP_SHIFT,
} from './snowflake';

describe('SnowflakeGenerator', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.MACHINE_ID;
  });

  it('generates unique string IDs with embedded timestamp', () => {
    const fixedNow = Number(EPOCH) + 123456;
    jest.spyOn(Date, 'now').mockReturnValue(fixedNow);

    const gen = new SnowflakeGenerator(3);
    const id1 = BigInt(gen.generate());
    const id2 = BigInt(gen.generate());

    expect(id2).toBeGreaterThan(id1);
    expect(id1 >> TIMESTAMP_SHIFT).toBe(123456n);
    expect(id2 - id1).toBe(1n);
  });

  it('resets sequence when timestamp advances', () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(Number(EPOCH) + 100);

    const gen = new SnowflakeGenerator(1);
    const first = BigInt(gen.generate());
    const second = BigInt(gen.generate());
    expect(second - first).toBe(1n);

    nowSpy.mockReturnValue(Number(EPOCH) + 101);
    const nextMs = BigInt(gen.generate());
    expect(nextMs >> TIMESTAMP_SHIFT).toBe(101n);
    expect(nextMs & ((1n << 17n) - 1n)).toBe(0n);
  });

  it('throws when machine ID is out of range', () => {
    expect(() => new SnowflakeGenerator(-1)).toThrow(
      /Machine ID must be between 0 and 31/,
    );
    expect(() => new SnowflakeGenerator(32)).toThrow(
      /Machine ID must be between 0 and 31/,
    );
  });

  it('reads MACHINE_ID from env when constructor arg is omitted', () => {
    process.env.MACHINE_ID = '5';
    const gen = new SnowflakeGenerator();
    const id = BigInt(gen.generate());
    expect((id >> 17n) & 31n).toBe(5n);
  });

  it('throws when clock moves backwards', () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(Number(EPOCH) + 200);
    const gen = new SnowflakeGenerator(0);
    gen.generate();

    nowSpy.mockReturnValue(Number(EPOCH) + 199);
    expect(() => gen.generate()).toThrow(/Clock moved backwards/);
  });

  it('exposes default snowflakeId helper', () => {
    const a = snowflakeId();
    const b = snowflakeId();
    expect(typeof a).toBe('string');
    expect(BigInt(b)).toBeGreaterThan(BigInt(a));
  });
});
