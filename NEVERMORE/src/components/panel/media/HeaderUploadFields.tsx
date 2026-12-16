/** Поле файла шапки: одно и то же в библиотеке и на странице турнира. */
export function HeaderUploadFields() {
  return (
    <>
      <label className="block text-sm">
        <span className="sr-only">Файл шапки</span>
        <input
          name="file"
          type="file"
          required
          accept="image/png,image/jpeg,image/webp"
          className="block w-full text-sm text-muted file:mr-3 file:min-h-11 file:rounded-xl file:border-0 file:bg-raised file:px-4 file:text-white"
        />
      </label>
      <p className="text-xs text-muted">PNG, JPG или WEBP до 5 МБ, лучше 1920×1080. Метаданные (EXIF, GPS) удаляются, файл перекодируется в WebP.</p>
    </>
  );
}
