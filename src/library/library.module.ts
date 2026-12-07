import { Module } from '@nestjs/common';
import { LibraryController } from './library.controller';
import { LibraryService } from './library.service';
import { JwtModule } from '@nestjs/jwt';
import { jwtConstants } from 'src/constants/jwtConstants';
import { ImageFactory } from 'src/cloudinary/image.factory';
import { CloudinaryService } from 'src/cloudinary/cloudinary.service';
import { BookModule } from 'src/book/book.module';
import { SupabaseAuthModule } from 'src/auth/supabase-auth.module';

@Module({
  imports: [
    JwtModule.register({
      secret: jwtConstants.secret,
    }),
    BookModule,
    SupabaseAuthModule,
  ],
  controllers: [LibraryController],
  providers: [LibraryService, ImageFactory, CloudinaryService],
})
export class LibraryModule {}
