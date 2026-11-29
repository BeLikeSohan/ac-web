import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { CurrentStore } from '../../common/decorators/current-store.decorator';
import { StoreAccessGuard } from '../../common/guards/store-access.guard';
import type { StoreView } from '../stores/stores.service';
import {
  CreateProductDto,
  ListProductsQueryDto,
  UpdateProductDto,
  UpdateStockDto,
} from './dto/product.dto';
import {
  MAX_IMAGES_PER_PRODUCT,
  ProductImagesService,
} from './product-images.service';
import { ProductsService } from './products.service';

/** The store id always comes from the guard-verified `store`, never from the body. */
@Controller('stores/:storeId/products')
@UseGuards(StoreAccessGuard)
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly images: ProductImagesService,
  ) {}

  @Get()
  list(@CurrentStore() store: StoreView, @Query() query: ListProductsQueryDto) {
    return this.products.list(store.id, query);
  }

  // Declared before ':productId' so "categories" isn't parsed as an id.
  @Get('categories')
  categories(@CurrentStore() store: StoreView) {
    return this.products.categories(store.id);
  }

  // Declared before ':productId' routes; a static path always wins over a param.
  @Post('reindex')
  @HttpCode(200)
  reindex(@CurrentStore() store: StoreView) {
    return this.products.reindex(store.id);
  }

  @Post()
  create(@CurrentStore() store: StoreView, @Body() dto: CreateProductDto) {
    return this.products.create(store.id, dto);
  }

  @Get(':productId')
  get(
    @CurrentStore() store: StoreView,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.products.get(store.id, productId);
  }

  @Patch(':productId')
  update(
    @CurrentStore() store: StoreView,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateProductDto,
  ) {
    return this.products.update(store.id, productId, dto);
  }

  @Patch(':productId/stock')
  updateStock(
    @CurrentStore() store: StoreView,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body() dto: UpdateStockDto,
  ) {
    return this.products.updateStock(store.id, productId, dto);
  }

  /**
   * multipart/form-data with one or more files in the "images" field. Type (jpeg, png,
   * webp; checked from the bytes) and size (IMAGE_MAX_BYTES) are validated. Returns
   * the updated product.
   */
  @Post(':productId/images')
  @UseInterceptors(FilesInterceptor('images', MAX_IMAGES_PER_PRODUCT))
  async uploadImages(
    @CurrentStore() store: StoreView,
    @Param('productId', ParseUUIDPipe) productId: string,
    @UploadedFiles() files: Express.Multer.File[] | undefined,
  ) {
    await this.images.upload(store.id, productId, files ?? []);
    return this.products.get(store.id, productId);
  }

  @Delete(':productId/images/:imageId')
  async removeImage(
    @CurrentStore() store: StoreView,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    await this.images.remove(store.id, productId, imageId);
    return this.products.get(store.id, productId);
  }

  @Delete(':productId')
  remove(
    @CurrentStore() store: StoreView,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.products.remove(store.id, productId);
  }
}
