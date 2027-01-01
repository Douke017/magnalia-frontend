import ngswConfig from '../../ngsw-config.json';

describe('PWA cache configuration (ngsw-config.json)', () => {
  it('checks the deployed shell on navigation and keeps an offline fallback', () => {
    expect(ngswConfig.navigationRequestStrategy).toBe('freshness');
    const shell = ngswConfig.assetGroups.find((group) => group.name === 'app');
    expect(shell?.installMode).toBe('prefetch');
    expect(shell?.resources.files).toContain(ngswConfig.index);
  });

  it('keeps vision binaries out of Angular version installation and cleanup', () => {
    const localGroups = ngswConfig.assetGroups.filter((group) =>
      group.resources.files.includes('/local/**'),
    );
    expect(localGroups.length).toBeGreaterThan(0);
    for (const group of localGroups) expect(group.resources.files).toContain('!/local/vision/**');
  });

  it('excludes authentication and private API routes from navigation URLs and data groups', () => {
    expect(ngswConfig.navigationUrls).toEqual(
      expect.arrayContaining(['!/api', '!/api/**', '!/mock-idp', '!/mock-idp/**']),
    );

    const dataGroups = (ngswConfig as { dataGroups?: unknown[] }).dataGroups ?? [];
    expect(dataGroups).toEqual([]);

    const allAssetPatterns = ngswConfig.assetGroups.flatMap((group) => group.resources.files ?? []);
    expect(
      allAssetPatterns.some((pattern) => pattern.includes('/api') || pattern.includes('/mock-idp')),
    ).toBe(false);
  });
});
