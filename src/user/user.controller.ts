import {
  Controller,
  BadRequestException,
  ForbiddenException,
  Get,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Param,
  Req,
  UploadedFile,
  UseInterceptors,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { User as SupabaseUser } from '@supabase/supabase-js';
import { SupabaseAuthGuard } from '../auth/supabase-auth.guard';
import { ImageFactory } from 'src/cloudinary/image.factory';
import { FileInterceptor } from '@nestjs/platform-express';
import { SupabaseAuthService } from 'src/auth/supabase-auth.service';
import {
  ForgotPasswordDto,
  LoginUserDto,
  RefreshSessionDto,
  RegisterUserDto,
  ResetPasswordDto,
  UpdateProfileDto,
} from '../dto/UserDto';

type SupabaseAuthenticatedRequest = Request & { user: SupabaseUser };

@Controller('user')
export class UserController {
  constructor(
    private readonly imageFactory: ImageFactory,
    private readonly authService: SupabaseAuthService,
  ) {}

  @HttpCode(HttpStatus.OK)
  @Post('register')
  register(@Body() body: RegisterUserDto) {
    return this.authService.register(body.email, body.password, body.name);
  }

  @HttpCode(HttpStatus.OK)
  @Post('login')
  login(@Body() body: LoginUserDto) {
    return this.authService.login(body.email, body.password);
  }

  @HttpCode(HttpStatus.OK)
  @Post('refresh')
  refreshSession(@Body() body: RefreshSessionDto) {
    return this.authService.refreshSession(body.refreshToken);
  }

  @HttpCode(HttpStatus.OK)
  @Post('forgot-password')
  forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.forgotPassword(body.email, body.redirectTo);
  }

  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body.accessToken, body.newPassword);
  }

  @UseGuards(SupabaseAuthGuard)
  @Get(':id')
  getProfile(
    @Param('id') id: string,
    @Req() request: SupabaseAuthenticatedRequest,
  ) {
    this.assertOwnProfile(id, request.user.id);
    return this.authService.getProfile(id, this.getAccessToken(request));
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':id')
  update(
    @Param('id') id: string,
    @Body() updateUser: UpdateProfileDto,
    @Req() request: SupabaseAuthenticatedRequest,
  ) {
    this.assertOwnProfile(id, request.user.id);
    return this.authService.updateProfile(
      id,
      this.getAccessToken(request),
      updateUser,
    );
  }

  @UseGuards(SupabaseAuthGuard)
  @Get()
  getAllUsers(@Req() request: SupabaseAuthenticatedRequest) {
    return this.authService.getAllProfiles(this.getAccessToken(request));
  }

  @UseGuards(SupabaseAuthGuard)
  @Post(':userId/thumbnail')
  @UseInterceptors(FileInterceptor('thumbnail'))
  async updateUserThumbnail(
    @Param('userId') userId: string,
    @UploadedFile() thumbnail: Express.Multer.File,
    @Req() request: SupabaseAuthenticatedRequest,
  ) {
    if (!thumbnail) {
      throw new BadRequestException('Thumbnail file is required');
    }

    if (userId !== request.user.id) {
      throw new ForbiddenException('You can only update your own thumbnail');
    }

    const publicUrl = await this.imageFactory.saveImage(
      'user_thumbnail',
      thumbnail,
    );

    const updatedUser = await this.authService.updateProfileThumbnail(
      request.user.id,
      this.getAccessToken(request),
      publicUrl,
    );
    return {
      message: 'Thumbnail updated successfully',
      data: updatedUser,
    };
  }

  private assertOwnProfile(
    requestedUserId: string,
    authenticatedUserId: string,
  ) {
    if (requestedUserId !== authenticatedUserId) {
      throw new ForbiddenException('You can only access your own profile');
    }
  }

  private getAccessToken(request: SupabaseAuthenticatedRequest): string {
    const authorization = request.headers.authorization;
    if (
      typeof authorization !== 'string' ||
      !authorization.startsWith('Bearer ')
    ) {
      throw new UnauthorizedException('Missing Bearer token');
    }

    return authorization.slice(7).trim();
  }
}
