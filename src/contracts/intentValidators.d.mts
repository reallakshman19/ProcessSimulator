type Validator = ((data:unknown)=>boolean) & {errors?:{instancePath:string;message:string}[] | null};
export const validatePackIntent:Validator;
export const validateNetwork:Validator;
export const validateWater:Validator;
export const validateMotionIntent:Validator;
