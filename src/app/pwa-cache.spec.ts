import ngswConfig from '../../ngsw-config.json';

describe('Configuracion de cache PWA (ngsw-config.json)', () => {
  it('excluye rutas de identidad y datos privados de la API de navigationUrls y dataGroups', () => {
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
