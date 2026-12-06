import { Module } from '@nestjs/common';
import { BookController } from './book.controller';
import { BookService } from './book.service';
import { ImageFactory } from 'src/cloudinary/image.factory';
import { CloudinaryService } from 'src/cloudinary/cloudinary.service';
import { SupabaseAuthModule } from 'src/auth/supabase-auth.module';

@Module({
  imports: [SupabaseAuthModule],
  controllers: [BookController],
  providers: [BookService, CloudinaryService, ImageFactory],
  exports: [BookService],
})
export class BookModule {}
