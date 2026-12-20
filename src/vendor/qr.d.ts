export default class QRCode {
  constructor(version: number, level: number)
  addData(data: string): void
  make(): void
  getModuleCount(): number
  isDark(row: number, column: number): boolean
}
