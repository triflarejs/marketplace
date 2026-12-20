declare global {
  namespace Express {
    interface Request {
      auth?: any;
      id?: string;
      rateLimit?: any;
    }
  }
}

export {};
