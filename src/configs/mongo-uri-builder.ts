export function buildMongoUri(clusterUrl: string, dbName: string): string {
  const [base, query] = clusterUrl.split('?');
  const cleanBase = base.replace(/\/[^/]*$/, '').replace(/\/$/, '');
  const uri = `${cleanBase}/${dbName}${query ? '?' + query : ''}`;
  return uri;
}
