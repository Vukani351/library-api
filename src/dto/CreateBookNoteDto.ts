import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class CreateBookNoteDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  thumbnail!: string;
}
