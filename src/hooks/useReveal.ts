import { useEffect } from 'react';

/**
 * Один IntersectionObserver на всё приложение.
 *
 * Каталог и ростер подгружаются асинхронно, поэтому наблюдать только за
 * `.reveal`, которые были в DOM на монтировании, недостаточно: новые карточки
 * появляются позже и оставались бы с opacity 0. MutationObserver досматривает
 * добавленные узлы и подписывает их на тот же observer.
 */
export function useReveal() {
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -50px 0px' }
    );

    const scan = (root: ParentNode) => {
      if (root instanceof Element && root.matches('.reveal:not(.is-visible)')) {
        observer.observe(root);
      }
      root.querySelectorAll('.reveal:not(.is-visible)').forEach((el) => {
        observer.observe(el);
      });
    };

    scan(document);

    const mutations = new MutationObserver((records) => {
      records.forEach((record) => {
        record.addedNodes.forEach((node) => {
          if (node instanceof Element) scan(node);
        });
      });
    });
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, []);
}
