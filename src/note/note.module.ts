import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { Book } from '../models/book.model';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { ImageFactory } from '../cloudinary/image.factory';
import { NoteController } from './note.controller';
import { NoteService } from './note.service';
import { JwtModule } from '@nestjs/jwt';
import { jwtConstants } from '../constants/jwtConstants';

@Module({
  imports: [
    SequelizeModule.forFeature([Book]),
    JwtModule.register({
      secret: jwtConstants.secret,
    }),
  ],
  controllers: [NoteController],
  providers: [NoteService, CloudinaryService, ImageFactory],
})
export class NoteModule {}
