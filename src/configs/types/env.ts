export type AppEnvironment = 'Development' | 'Staging' | 'Production';

export type AppConfig = {
  appEnvironment: AppEnvironment;
};

export type ServerConfig = {
  port: number;
  allowedOrigins: string[];
  rateLimit: {
    timeframeInSeconds: number;
    maxRequests: number;
  };
  baseUrl: string;
};

export type EnvironmentConfigs = {
  appConfig: AppConfig;
  serverConfig: ServerConfig;
};
