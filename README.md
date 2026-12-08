# Neo News frontend

Este sitio estático consume datos de la API de Neo News en Neo Server. No contiene scraper ni base de datos. Los datos se actualizan en el backend cada 30 minutos, sin crear commits en este repositorio.

La versión del frontend se publica solo cuando cambia su código. La API se configura al compilar mediante `NEWS_API_BASE_URL`. El botón “Actualizar ahora” solicita un nuevo scraping en segundo plano.
