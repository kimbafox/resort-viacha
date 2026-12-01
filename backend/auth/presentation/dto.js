import { RequestDto, required as r, optional as o } from '../../shared/dto.js';

export class CredentialsDto extends RequestDto {static fields={email:r('string'),password:r('string')};}
export class ProfileDto extends RequestDto {static fields={name:o('string'),description:o('string'),profileImage:o('string')};}
export class CreateEmployeeDto extends RequestDto {static fields={email:r('string'),password:r('string'),name:r('string'),department:r('string'),role:r('string')};}
export class UpdateEmployeeDto extends RequestDto {static fields={name:r('string'),department:r('string'),role:r('string'),active:r('boolean')};}
