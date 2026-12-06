import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator'

export class RegisterDto {
  @IsEmail()
  @MaxLength(254)
  email!: string

  @IsString()
  @MinLength(2)
  @MaxLength(24)
  displayName!: string

  @IsString()
  @MinLength(7)
  @MaxLength(20)
  @Matches(/^\+?[0-9\s()-]+$/)
  phoneNumber!: string

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string
}

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string
}

export class RequestPasswordResetDto {
  @IsEmail()
  @MaxLength(254)
  email!: string
}

export class ResetPasswordDto {
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  token!: string

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPassword!: string
}

export class CompleteGoogleRegistrationDto {
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  token!: string

  @IsString()
  @MinLength(7)
  @MaxLength(20)
  @Matches(/^\+?[0-9\s()-]+$/)
  phoneNumber!: string
}

export class FounderBootstrapDto {
  @IsEmail()
  @MaxLength(254)
  email!: string

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  newPassword!: string
}

export class DeleteAccountDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string
}

export interface AuthUser {
  id: string
  email: string
  displayName: string
  role: UserRole
  createdAt: string
}
import type { UserRole } from './roles.js'
