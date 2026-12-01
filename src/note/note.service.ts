import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { ImageFactory } from '../cloudinary/image.factory';
import { CreateBookNoteDto } from '../dto/CreateBookNoteDto';
import { Book } from '../models/book.model';

@Injectable()
export class NoteService {
  constructor(
    @InjectModel(Book) private readonly bookModel: typeof Book,
    private readonly imageFactory: ImageFactory,
  ) {}

  async uploadBookNote(
    bookId: number,
    note: CreateBookNoteDto,
    file: Express.Multer.File,
  ): Promise<{ book_id: number; thumbnail: string; url: string }> {
    const book = await this.bookModel.findByPk(bookId, {
      attributes: ['id'],
    });

    if (!book) {
      throw new NotFoundException(`Book with id ${bookId} not found`);
    }

    const url = await this.imageFactory.saveImage(note.thumbnail, file);
    return { book_id: bookId, thumbnail: note.thumbnail, url };
  }
}
