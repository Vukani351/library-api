/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import pino from 'pino';
import { jwtConstants } from '../constants/jwtConstants';
import { Request } from 'express';

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = pino({
    name: AuthGuard.name,
    level: process.env.LOG_LEVEL || 'info',
  });

  constructor(private jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: { id?: string | number } }>();
    const endpoint = `${request.method} ${request.originalUrl ?? request.url}`;
    const token = this.extractTokenFromHeader(request);
    if (!token) {
      this.logger.warn(
        {
          event: 'auth.guard.rejected',
          function: 'canActivate',
          guard: 'jwt',
          endpoint,
          reason: 'missing_bearer_token',
        },
        'Request authentication rejected',
      );
      throw new UnauthorizedException();
    }
    try {
      /*
       * TODO:
       * Use this way to actually get the user Id from the token each time. make that a public function
       */
      const payload = await this.jwtService.verifyAsync(token, {
        secret: jwtConstants.secret,
      });
      // 💡 We're assigning the payload to the request object here
      // so that we can access it in our route handlers
      request['user'] = payload;
      this.logger.info(
        {
          event: 'auth.guard.accepted',
          function: 'canActivate',
          guard: 'jwt',
          endpoint,
          userId: request.user?.id,
        },
        'Request authenticated',
      );
    } catch (error) {
      this.logger.warn(
        {
          event: 'auth.guard.rejected',
          function: 'canActivate',
          guard: 'jwt',
          endpoint,
          err: error,
        },
        'Request authentication rejected',
      );
      throw new UnauthorizedException();
    }
    return true;
  }

  private extractTokenFromHeader(request: Request): string | undefined {
    const [type, token] = request.headers.authorization?.split(' ') ?? [];
    return type === 'Bearer' ? token : undefined;
  }
}
