import ngswConfig from '../../ngsw-config.json';

describe('PWA cache configuration (ngsw-config.json)', () => {
  it('excludes authentication and private API routes from navigation URLs and data groups', () => {
    expect(ngswConfig.navigationUrls).toEqual(
      expect.arrayContaining([
        '!/api',
        '!/api/**',
        '!/mock-idp',
        '!/mock-idp/**',
      ]),
    );

    const dataGroups =
      (ngswConfig as { dataGroups?: unknown[] }).dataGroups ?? [];
    expect(dataGroups).toEqual([]);

    const allAssetPatterns = ngswConfig.assetGroups.flatMap(
      (group) => group.resources.files ?? [],
    );
    expect(
      allAssetPatterns.some(
        (pattern) => pattern.includes('/api') || pattern.includes('/mock-idp'),
      ),
    ).toBe(false);
  });
});
