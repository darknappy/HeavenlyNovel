import {
  buildCandidateUrl,
  discoverOpdsServers,
  extractUrlSuffix,
  getLanHosts,
} from '../discover';

describe('getLanHosts', () => {
  it('returns the /24 hosts excluding the device itself', () => {
    const hosts = getLanHosts('192.168.1.37');
    expect(hosts).toHaveLength(253);
    expect(hosts[0]).toBe('192.168.1.1');
    expect(hosts).toContain('192.168.1.254');
    expect(hosts).not.toContain('192.168.1.37');
  });

  it('returns nothing for invalid addresses', () => {
    expect(getLanHosts('')).toEqual([]);
    expect(getLanHosts('192.168.1')).toEqual([]);
    expect(getLanHosts('999.1.1.1')).toEqual([]);
    expect(getLanHosts('fe80::1')).toEqual([]);
  });
});

describe('extractUrlSuffix', () => {
  it('keeps the Kavita API-key path', () => {
    expect(
      extractUrlSuffix('http://192.168.1.50:5000/api/Opds/mi-clave/'),
    ).toBe('/api/Opds/mi-clave/');
  });

  it('returns empty for invalid URLs', () => {
    expect(extractUrlSuffix('not a url')).toBe('');
    expect(extractUrlSuffix('')).toBe('');
  });
});

describe('buildCandidateUrl', () => {
  it('omits the default HTTP port', () => {
    expect(buildCandidateUrl('192.168.1.9', 80, '/opds')).toBe(
      'http://192.168.1.9/opds',
    );
    expect(buildCandidateUrl('192.168.1.9', 5000, '/api/Opds/k/')).toBe(
      'http://192.168.1.9:5000/api/Opds/k/',
    );
  });
});

describe('discoverOpdsServers', () => {
  const okResponse = { ok: true } as Response;

  it('finds the server again after an IP change by reusing the suffix', async () => {
    const fetchFn = jest.fn(async (url: string) =>
      url === 'http://192.168.1.50:5000/api/Opds/mi-clave/'
        ? okResponse
        : Promise.reject(new Error('unreachable')),
    );

    const found = await discoverOpdsServers({
      suffix: '/api/Opds/mi-clave/',
      fetchFn: fetchFn as never,
      getIp: async () => '192.168.1.37',
    });

    expect(found).toEqual([
      { url: 'http://192.168.1.50:5000/api/Opds/mi-clave/', kind: 'kavita' },
    ]);
  });

  it('probes well-known OPDS entry points without a suffix', async () => {
    const fetchFn = jest.fn(async (url: string) =>
      url === 'http://192.168.1.7:8080/opds'
        ? okResponse
        : Promise.reject(new Error('unreachable')),
    );

    const found = await discoverOpdsServers({
      fetchFn: fetchFn as never,
      getIp: async () => '192.168.1.37',
    });

    expect(found).toContainEqual({
      url: 'http://192.168.1.7:8080/opds',
      kind: 'opds',
    });
  });

  it('returns nothing when the device IP is unavailable', async () => {
    const found = await discoverOpdsServers({
      fetchFn: jest.fn() as never,
      getIp: async () => '',
    });
    expect(found).toEqual([]);
  });
});
