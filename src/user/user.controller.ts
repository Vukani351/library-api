import {
  Controller,
  Get,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Param,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { UserService } from './user.service';
import { User } from '../models/user.model';
import { AuthGuard } from '../auth/auth.guard';
import { ImageFactory } from 'src/cloudinary/image.factory';
import { FileInterceptor } from '@nestjs/platform-express';
import { SupabaseAuthService } from 'src/auth/supabase-auth.service';
import {
  ForgotPasswordDto,
  LoginUserDto,
  RegisterUserDto,
  ResetPasswordDto,
} from '../dto/UserDto';

@Controller('user')
export class UserController {
  constructor(
    private readonly userService: UserService,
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
  @Post('forgot-password')
  forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.forgotPassword(body.email, body.redirectTo);
  }

  @HttpCode(HttpStatus.OK)
  @Post('reset-password')
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body.accessToken, body.newPassword);
  }

  @UseGuards(AuthGuard)
  @Get(':id')
  getProfile(@Param('id') id: number) {
    return this.userService.getProfile(id);
  }

  @UseGuards(AuthGuard)
  @Post(':id')
  update(@Param('id') id: string, @Body() updateUser: Partial<User>) {
    return this.userService.updateUser(Number(id), updateUser);
  }

  @Get()
  getAllUsers() {
    return this.userService.getAllUsers();
  }

  @Post(':userId/thumbnail')
  @UseInterceptors(FileInterceptor('thumbnail'))
  async updateUserThumbnail(
    @Param('userId') userId: string,
    @UploadedFile() thumbnail: Express.Multer.File,
  ) {
    // Save image to Cloudinary
    const publicUrl = await this.imageFactory.saveImage(
      'user_thumbnail',
      thumbnail,
    );

    const updatedUser = await this.userService.updateThumbnail(
      Number(userId),
      publicUrl,
    );
    return {
      message: 'Thumbnail updated successfully',
      data: updatedUser,
    };
  }
}
