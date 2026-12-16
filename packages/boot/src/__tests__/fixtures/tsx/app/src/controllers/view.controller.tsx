import { controller } from '@venizia/ignis-kernel';

const Page = () => {
  return <main>home</main>;
};

@controller({ path: '/' })
export class ViewController {
  render() {
    return Page;
  }
}
