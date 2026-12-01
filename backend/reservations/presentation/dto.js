import { RequestDto, required as r, optional as o } from '../../shared/dto.js';
export class RoomBookingDto extends RequestDto {static fields={room:r('string'),checkIn:r('string'),checkOut:r('string'),guests:r('integer'),paymentMethod:r('string')};}
export class ExperienceBookingDto extends RequestDto {static fields={service:r('string'),day:r('string'),slot:r('string'),guests:r('integer'),method:r('string')};}
export class PaymentDto extends RequestDto {static fields={action:r('string'),reference:r('string')};}
export class CheckInDto extends RequestDto {static fields={reservationId:r('integer'),roomId:r('integer')};}
export class ProofDto extends RequestDto {static fields={paymentId:r('integer'),reference:r('string')};}
export class ReviewDto extends RequestDto {static fields={approve:r('boolean')};}
export class ChargeDto extends RequestDto {static fields={productId:r('integer'),quantity:r('integer')};}
export class SettlementDto extends RequestDto {static fields={amountCents:r('integer'),method:r('string'),reference:r('string')};}
export class StayProofDto extends RequestDto {static fields={reference:r('string')};}
export class TaskDto extends RequestDto {static fields={status:r('string')};}
export class ProductDto extends RequestDto {static fields={name:r('string'),category:r('string'),priceCents:r('integer')};}
export class PaymentSettingsDto extends RequestDto {static fields={beneficiary:r('string'),instructions:r('string'),qrImage:o('string')};}
export class ResortCatalogDto extends RequestDto {static fields={kind:r('string'),id:r('string'),name:r('string'),price:r('integer'),enabled:r('boolean'),capacity:o('integer'),slots:o('strings'),image:o('string'),description:o('string'),category:o('string'),stock:o('integer')};}
