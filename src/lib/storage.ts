// 쿠키를 막은 브라우저에서는 localStorage에 손대기만 해도 예외가 난다.
// 여기에 두는 값은 편의용이라, 쓸 수 없으면 저장 없이 계속 진행한다.

export function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    console.warn('브라우저 저장 공간을 쓸 수 없습니다.', error);
    return null;
  }
}

export function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    console.warn('브라우저 저장 공간에 저장하지 못했습니다.', error);
  }
}
