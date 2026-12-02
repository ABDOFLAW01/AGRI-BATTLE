import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsString,
  MaxLength,
  Min,
  MinLength,
  IsOptional,
} from 'class-validator'

export class CreateQuestionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  examId?: string

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  prompt!: string

  @IsString()
  @MinLength(2)
  @MaxLength(80)
  subject!: string

  @IsIn(['easy', 'medium', 'hard'])
  difficulty!: 'easy' | 'medium' | 'hard'

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(6)
  @IsString({ each: true })
  choices!: string[]

  @IsInt()
  @Min(0)
  correctIndex!: number
}

export class SubmitAnswerDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  questionId!: string

  @IsInt()
  @Min(0)
  selectedIndex!: number
}
