import { Module } from '@nestjs/common';
import { UserController } from './user.controller';
import { CloudinaryService } from 'src/cloudinary/cloudinary.service';
import { ImageFactory } from '../cloudinary/image.factory';
import { SupabaseAuthModule } from '../auth/supabase-auth.module';

@Module({
  imports: [SupabaseAuthModule],
  controllers: [UserController],
  providers: [CloudinaryService, ImageFactory],
})
export class UserModule {}
