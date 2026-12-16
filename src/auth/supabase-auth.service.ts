import {
  BadRequestException,
  InternalServerErrorException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import pino from 'pino';
import type { Database } from 'src/database/supabase.types';

export type ProfileUpdateData = {
  name?: string;
  email?: string;
  status?: string;
  address?: string;
};

@Injectable()
export class SupabaseAuthService {
  private readonly supabase: SupabaseClient<Database>;
  private readonly url: string;
  private readonly key: string;
  private readonly logger = pino({
    name: SupabaseAuthService.name,
    level: process.env.LOG_LEVEL || 'info',
  });

  constructor(private readonly configService: ConfigService) {
    const url = this.configService.get<string>('VITE_SUPABASE_URL');
    const key = this.configService.get<string>('VITE_SUPABASE_ANON_KEY');

    if (!url || !key) {
      throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY must be set');
    }

    this.url = url;
    this.key = key;

    this.supabase = createClient<Database>(url, key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  async register(email: string, password: string, name?: string) {
    this.logger.info({ event: 'auth.signup.started', email }, 'Signup started');

    try {
      const { data, error } = await this.supabase.auth.signUp({
        email,
        password,
        options: { data: name ? { name } : undefined },
      });

      if (error) {
        this.logger.warn(
          {
            event: 'auth.signup.failed',
            email,
            status: error.status,
            code: error.code,
            err: error.message,
          },
          'Supabase signup failed',
        );
        throw new BadRequestException(error.message);
      }

      this.logger.info(
        {
          event: 'auth.signup.succeeded',
          email,
          userCreated: Boolean(data.user),
          sessionCreated: Boolean(data.session),
        },
        'Signup succeeded',
      );

      return { user: data.user, session: data.session };
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      this.logger.error(
        { event: 'auth.signup.error', email, err: error },
        'Unexpected signup error',
      );
      throw error;
    }
  }

  async login(email: string, password: string) {
    this.logger.info({ event: 'auth.login.started', email }, 'Login started');

    try {
      const { data, error } = await this.supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error || !data.user || !data.session) {
        const message =
          error?.message || 'Login did not return an authenticated session';
        this.logger.warn(
          { event: 'auth.login.failed', email, err: message },
          'Supabase login failed',
        );
        throw new UnauthorizedException(message);
      }

      const { data: profile, error: profileError } =
        await this.createUserClient(data.session.access_token)
          .from('profiles')
          .select('*, name:display_name, thumbnail:avatar_url')
          .eq('id', data.user.id)
          .maybeSingle();

      if (profileError) {
        this.logger.error(
          {
            event: 'auth.login.profile_lookup_failed',
            email,
            err: profileError.message,
          },
          'Profile lookup failed during login',
        );
        throw new InternalServerErrorException(
          `Failed to retrieve user profile: ${profileError.message}`,
        );
      }

      this.logger.info(
        {
          event: 'auth.login.succeeded',
          email,
          profileFound: Boolean(profile),
        },
        'Login succeeded',
      );

      return {
        session: data.session,
        profile,
      };
    } catch (error) {
      if (
        error instanceof UnauthorizedException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }

      this.logger.error(
        { event: 'auth.login.error', email, err: error },
        'Unexpected login error',
      );
      throw error;
    }
  }

  async verifyToken(accessToken: string) {
    const { data, error } = await this.supabase.auth.getUser(accessToken);

    if (error || !data.user) {
      this.logger.warn(
        { event: 'auth.token_verification.failed', err: error?.message },
        'Supabase token verification failed',
      );
      throw new UnauthorizedException('Invalid or expired token');
    }

    return data.user;
  }

  async refreshSession(refreshToken: string) {
    this.logger.info(
      { event: 'auth.session_refresh.started' },
      'Session refresh started',
    );

    try {
      const { data, error } = await this.supabase.auth.refreshSession({
        refresh_token: refreshToken,
      });

      if (error || !data.session || !data.user) {
        this.logger.warn(
          {
            event: 'auth.session_refresh.failed',
            status: error?.status,
            code: error?.code,
            err: error?.message ?? 'No refreshed session returned',
          },
          'Session refresh failed',
        );
        throw new UnauthorizedException(
          'Refresh token is invalid or expired; please sign in again',
        );
      }

      this.logger.info(
        { event: 'auth.session_refresh.succeeded' },
        'Session refresh succeeded',
      );
      return { user: data.user, session: data.session };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      this.logger.error(
        { event: 'auth.session_refresh.error', err: error },
        'Unexpected session refresh error',
      );
      throw error;
    }
  }

  createAuthenticatedClient(
    accessToken: string,
  ): SupabaseClient<Database> {
    return this.createUserClient(accessToken);
  }

  async getProfile(userId: string, accessToken: string) {
    const { data: profile, error } = await this.createUserClient(accessToken)
      .from('profiles')
      .select(
        'id, name:display_name, status, address, thumbnail:avatar_url',
      )
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      this.logger.error(
        { event: 'profile.get.failed', userId, err: error.message },
        'Failed to retrieve user profile',
      );
      throw new InternalServerErrorException(
        `Failed to retrieve user profile: ${error.message}`,
      );
    }

    if (!profile) {
      this.logger.warn(
        { event: 'profile.get.not_found', userId },
        'User profile not found',
      );
      throw new NotFoundException('User profile not found');
    }

    return profile;
  }

  async getAllProfiles(accessToken: string) {
    const { data: profiles, error } = await this.createUserClient(accessToken)
      .from('profiles')
      .select(
        'id, name:display_name, status, address, thumbnail:avatar_url',
      );

    if (error) {
      this.logger.error(
        { event: 'profile.list.failed', err: error.message },
        'Failed to retrieve user profiles',
      );
      throw new InternalServerErrorException(
        `Failed to retrieve user profiles: ${error.message}`,
      );
    }

    return profiles;
  }

  async updateProfile(
    userId: string,
    accessToken: string,
    updateData: ProfileUpdateData,
  ) {
    const updates: Database['public']['Tables']['profiles']['Update'] = {};
    if (updateData.name !== undefined) {
      updates.display_name = updateData.name;
    }
    if (updateData.status !== undefined) {
      updates.status = updateData.status;
    }
    if (updateData.address !== undefined) {
      updates.address = updateData.address;
    }

    if (updateData.email !== undefined) {
      const authUser = await this.updateAuthEmail(
        accessToken,
        updateData.email,
      );
      updates.phone = authUser.email;
    }

    if (Object.keys(updates).length === 0) {
      throw new BadRequestException('At least one profile field is required');
    }

    const { data: profile, error } = await this.createUserClient(accessToken)
      .from('profiles')
      .update(updates)
      .eq('id', userId)
      .select(
        'id, name:display_name, status, address, thumbnail:avatar_url',
      )
      .maybeSingle();

    if (error) {
      this.logger.error(
        { event: 'profile.update.failed', userId, err: error.message },
        'Failed to update user profile',
      );
      throw new InternalServerErrorException(
        `Failed to update user profile: ${error.message}`,
      );
    }

    if (!profile) {
      this.logger.warn(
        { event: 'profile.update.not_found', userId },
        'User profile not found during update',
      );
      throw new NotFoundException('User profile not found');
    }

    return profile;
  }

  async updateProfileThumbnail(
    userId: string,
    accessToken: string,
    thumbnailUrl: string,
  ) {
    const { data: profile, error } = await this.createUserClient(accessToken)
      .from('profiles')
      .update({ avatar_url: thumbnailUrl })
      .eq('id', userId)
      .select('id, avatar_url')
      .maybeSingle();

    if (error) {
      this.logger.error(
        {
          event: 'profile.thumbnail_update.failed',
          userId,
          err: error.message,
        },
        'Failed to update profile thumbnail',
      );
      throw new InternalServerErrorException(
        `Failed to update profile thumbnail: ${error.message}`,
      );
    }

    if (!profile) {
      this.logger.warn(
        { event: 'profile.thumbnail_update.not_found', userId },
        'User profile not found during thumbnail update',
      );
      throw new NotFoundException('User profile not found');
    }

    return profile;
  }

  private async updateAuthEmail(accessToken: string, email: string) {
    const response = await fetch(
      `${this.url.replace(/\/+$/, '')}/auth/v1/user`,
      {
        method: 'PUT',
        headers: {
          apikey: this.key,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email }),
      },
    );

    if (!response.ok) {
      const error = (await response.json()) as {
        message?: string;
        msg?: string;
      };

      this.logger.warn(
        {
          event: 'auth.email_update.failed',
          status: response.status,
          err: error.message || error.msg,
        },
        'Supabase email update failed',
      );

      if (response.status === 401) {
        throw new UnauthorizedException(
          error.message || error.msg || 'Invalid or expired access token',
        );
      }

      throw new BadRequestException(
        error.message || error.msg || 'Unable to update email',
      );
    }

    return (await response.json()) as { email: string };
  }

  private createUserClient(accessToken: string): SupabaseClient<Database> {
    return createClient<Database>(this.url, this.key, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
      global: {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    });
  }

  async forgotPassword(email: string, redirectTo?: string) {
    this.logger.info(
      { event: 'auth.password_recovery.started', email },
      'Password recovery requested',
    );
    const defaultRedirect =
      this.configService.get<string>('PASSWORD_RESET_REDIRECT_URL') ||
      undefined;

    const { error } = await this.supabase.auth.resetPasswordForEmail(email, {
      redirectTo: redirectTo || defaultRedirect,
    });

    if (error) {
      this.logger.error(
        {
          event: 'auth.password_recovery.failed',
          email,
          err: error.message,
        },
        'Password recovery request failed',
      );
      throw new BadRequestException(error.message);
    }

    this.logger.info(
      {
        event: 'auth.password_recovery.succeeded',
        email,
      },
      'Password recovery request accepted',
    );
    return {
      message: 'If an account exists for that email, a reset link has been sent.',
    };
  }

  async resetPassword(accessToken: string, newPassword: string) {
    const { data: userData, error: userError } =
      await this.supabase.auth.getUser(accessToken);

    if (userError || !userData.user) {
      this.logger.warn(
        {
          event: 'auth.password_reset.token_invalid',
          err: userError?.message,
        },
        'Password reset token validation failed',
      );
      throw new UnauthorizedException('Invalid or expired recovery token');
    }

    const response = await fetch(
      `${this.url.replace(/\/+$/, '')}/auth/v1/user`,
      {
        method: 'PUT',
        headers: {
          apikey: this.key,
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ password: newPassword }),
      },
    );

    if (!response.ok) {
      const error = (await response.json()) as {
        message?: string;
        msg?: string;
      };

      this.logger.error(
        {
          event: 'auth.password_reset.failed',
          userId: userData.user.id,
          status: response.status,
          err: error.message || error.msg,
        },
        'Supabase password update failed',
      );

      if (response.status === 401) {
        throw new UnauthorizedException(
          error.message || error.msg || 'Invalid or expired recovery token',
        );
      }

      throw new BadRequestException(
        error.message || error.msg || 'Unable to update password',
      );
    }

    this.logger.info(
      { event: 'auth.password_reset.succeeded', userId: userData.user.id },
      'Password reset succeeded',
    );
    return {
      message: 'Password updated successfully.',
    };
  }
}