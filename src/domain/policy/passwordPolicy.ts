export const minimumPasswordLength = 8;
export const maximumPasswordLength = 128;

export const isAcceptablePassword = (password: string) => password.length >= minimumPasswordLength && password.length <= maximumPasswordLength;
