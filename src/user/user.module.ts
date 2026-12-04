import { Module } from '@nestjs/common';
import { UserService } from './user.service';
import { UserController } from './user.controller';
import { SequelizeModule } from '@nestjs/sequelize';
import { User } from '../models/user.model';
import { Library } from '../models/library.model';
import { Wishlist } from '../models/wishlist.model';
import { JwtModule } from '@nestjs/jwt';
import { jwtConstants } from 'src/constants/jwtConstants';
import { CloudinaryService } from 'src/cloudinary/cloudinary.service';
import { ImageFactory } from '../cloudinary/image.factory';
import { SupabaseAuthModule } from '../auth/supabase-auth.module';

@Module({
  imports: [
    SequelizeModule.forFeature([User, Library, Wishlist]),
    SupabaseAuthModule,
    JwtModule.register({
      secret: jwtConstants.secret,
    }), 
  ],
  controllers: [UserController],
  providers: [UserService, CloudinaryService, ImageFactory],
})
export class UserModule {}
