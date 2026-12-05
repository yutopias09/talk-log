// Vite の「?worker&inline」：Worker のコードを1つの HTML に埋め込んで読み込む
declare module "*?worker&inline" {
  const WorkerFactory: { new (): Worker };
  export default WorkerFactory;
}
