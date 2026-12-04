import type { AppEnvironment, EnvironmentConfigs } from './types/env';

export function loadEnvConfigs(): EnvironmentConfigs {
  return {
    appConfig: {
      appEnvironment:
        (process.env.APP_ENVIRONMENT as AppEnvironment) || 'Development',
      authTokenSecret: process.env.AUTH_TOKEN_SECRET,
      authRefreshTokenSecret: process.env.AUTH_REFRESH_TOKEN_SECRET,
      googleClientId: process.env.GOOGLE_CLIENT_ID,
      resetPasswordSecret: process.env.RESET_PASSWORD_SECRET,
    },
    serverConfig: {
      port: Number(process.env.PORT) || 8080,
      allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((o) => o.trim()),
      rateLimit: {
        timeframeInSeconds:
          Number(process.env.RATE_LIMIT_TIMEFRAME_SECONDS) || 60,
        maxRequests: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 10,
      },
      baseUrl: process.env.BASE_URL || `http://localhost:8080`,
    },
    databaseConfig: {
      username: process.env.MONGO_USERNAME ?? '',
      password: process.env.MONGO_PASSWORD ?? '',
      clusterUrl: process.env.MONGO_CLUSTER_URI ?? '',
      appDatabaseName: process.env.MONGO_DB_NAME ?? '',
    },
  };
}
